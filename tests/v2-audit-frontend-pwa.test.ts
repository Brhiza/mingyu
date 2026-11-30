import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import vm from 'node:vm';
import { currentLiveDivinationSnapshot } from '../src/app/components/divination/useAutoDivinationHistory';
import { waitForCardBatch } from '../src/app/components/divination/CardDrawStudio';
import { resolveApiOrigin, resolveBrandConfig } from '../src/brand-config';
import { applyPwaUpdate, downloadOfflinePack, initPwaLifecycle, inspectOfflinePackStatus, type PwaOfflineManifest } from '../src/lib/pwa';
import { ASSET_CACHE_NAME, ensureAssetPackage, getRemoteSkins, getSkinLogoUrl, loadAssetManifest, setCustomAssetOriginOverride, warmAssetPackageInBackground } from '../src/remote-assets';
import { methodIds } from '../src/schema';
import { BACKUP_FORMAT_TAG, importLocalDataBackup, importLocalDataBackupAsync } from '../src/v2-ui/data-backup';
import { loadDivinationRecordResult, MAX_DIVINATION_RECORDS, saveDivinationRecord } from '../src/v2-ui/cases-store';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';
import { clearLegacyAiCredentials, hasLegacyAiCredentials } from '../src/v2-ui/legacy-migration';
import { AGENT_SESSIONS_STORAGE_KEY, commitAgentSessions, createEmptyAgentSession, loadAgentSessions, onAgentSessionsChange } from '../src/web-agent-storage';
import { changeWebAiDraftBaseUrl, deleteWebAiProfile, diagnoseWebAiConnection, normalizeWebAiDraft, readWebAiConfig, saveWebAiProfile, WEB_AI_STORAGE_KEYS, writeWebAiConfig } from '../src/web-ai';
import { DEFAULT_GLOBAL_RULES, GLOBAL_RULES_STORAGE_KEY, loadGlobalRules } from '../src/web-settings';
import { getTarotCardImageUrl } from '../src/web-boards/tarot-card-art';
import { runRangeScanInBackground } from '../src/workers/range-runner';
import { generateApiDocsHtml, generateApiDocsMarkdown } from '../scripts/generate-api-docs';
import { generateOpenApiDocument } from '../scripts/generate-openapi';
import viteConfig from '../vite.config';

function setGlobal(t: TestContext, key: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function createStorage(failing: readonly string[] = []): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    setItem(key, value) {
      if (failing.includes(key)) throw new Error('quota');
      items.set(key, value);
    },
    removeItem: (key) => { items.delete(key); },
    clear: () => { items.clear(); },
  };
}

function useStorage(t: TestContext, storage = createStorage()) {
  const browser = Object.assign(new EventTarget(), { localStorage: storage });
  setGlobal(t, 'window', browser);
  setGlobal(t, 'localStorage', storage);
  return { browser, storage };
}

function backup(items: Record<string, string>): string {
  return JSON.stringify({ format: BACKUP_FORMAT_TAG, schemaVersion: 1, items });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

test('跨源草稿清除密钥和模型，诊断使用校验后的草稿，末个方案可删除', async (t) => {
  const { storage } = useStorage(t);
  const saved = saveWebAiProfile({ baseUrl: 'https://first.example/v1', apiKey: 'key-A', model: 'model-A' });
  const draft = changeWebAiDraftBaseUrl(saved, 'https://FIRST.example:443/compatible/');
  assert.deepEqual(normalizeWebAiDraft(draft), {
    baseUrl: 'https://first.example/compatible', apiKey: 'key-A', model: 'model-A',
  });
  const changed = changeWebAiDraftBaseUrl(draft, ' https://second.example:444/v1/ ');
  assert.deepEqual(normalizeWebAiDraft(changed), {
    baseUrl: 'https://second.example:444/v1', apiKey: '', model: '',
  });
  assert.equal(changeWebAiDraftBaseUrl(draft, 'https://first.example@second.example').apiKey, '');
  assert.throws(() => normalizeWebAiDraft({ ...draft, baseUrl: 'https://first.example/?key=1' }));
  let requests = 0;
  await diagnoseWebAiConnection(changed, async (url, init) => {
    requests++;
    assert.equal(url, 'https://second.example:444/v1/models');
    assert.equal(new Headers(init?.headers).has('authorization'), false);
    return Response.json({ data: [{ id: 'model-B' }] });
  });
  assert.equal(requests, 1);
  assert.equal(readWebAiConfig().apiKey, 'key-A');

  storage.setItem(WEB_AI_STORAGE_KEYS.baseUrl, 'https://another.example/v1');
  assert.equal(readWebAiConfig().apiKey, '');
  writeWebAiConfig({ baseUrl: 'https://first.example/v1', apiKey: 'key-A', model: 'model-A' });
  assert.deepEqual(deleteWebAiProfile(saved.id), []);
  assert.deepEqual(readWebAiConfig(), { baseUrl: '', apiKey: '', model: '' });
  assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.activeProfileId), null);
  assert.equal(storage.getItem(WEB_AI_STORAGE_KEYS.credentials), null);
});

test('清理旧版保留密钥时留下其它偏好', (t) => {
  const { storage } = useStorage(t);
  storage.setItem('shiyue-ai-keys-v1', '{"legacy":"secret"}');
  storage.setItem('shiyue-preferences', JSON.stringify({
    theme: 'jade', aiChannels: [{ id: 'legacy', apiKey: 'secret' }], aiConfig: { model: 'm', apiKey: 'secret' },
  }));
  assert.equal(hasLegacyAiCredentials(), true);
  clearLegacyAiCredentials();
  assert.equal(hasLegacyAiCredentials(), false);
  assert.deepEqual(JSON.parse(storage.getItem('shiyue-preferences')!), {
    theme: 'jade', aiChannels: [{ id: 'legacy' }], aiConfig: { model: 'm' },
  });
});

test('会话读取逐层剔除坏记录，按 ID 写入保留导入和其它标签页的会话', (t) => {
  const { browser, storage } = useStorage(t);
  const a = createEmptyAgentSession();
  const b = createEmptyAgentSession();
  storage.setItem(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify([null, { id: 'bad' }, {
    ...a,
    messages: [null, {
      id: 'message', role: 'assistant', content: '已收内容', createdAt: a.createdAt, status: 'streaming',
      toolTraces: [null, { id: 4 }, {
        id: 'trace', name: 'calculate', label: '排盘', argsText: '{}', status: 'success',
        summary: { title: 13, tags: ['塔罗', 7], lines: null },
      }],
    }],
    apiHistory: [
      { role: 'tool', content: 'orphan', tool_call_id: 'missing' },
      { role: 'user', content: '问题' },
      { role: 'assistant', content: null, tool_calls: [{ id: 'incomplete', type: 'function', function: { name: 'calculate', arguments: '{}' } }] },
      { role: 'assistant', content: '完整回答' },
      { role: 'user', content: false },
    ],
  }]));
  const mounted = loadAgentSessions();
  assert.equal(mounted.length, 1);
  assert.equal(mounted[0].messages[0].status, 'stopped');
  assert.deepEqual(mounted[0].messages[0].toolTraces?.map((trace) => trace.summary?.tags), [['塔罗']]);
  assert.deepEqual(mounted[0].apiHistory.map(({ content }) => content), ['问题', '完整回答']);

  let updates = 0;
  const unsubscribe = onAgentSessionsChange(() => { updates++; });
  t.after(unsubscribe);
  const restored = importLocalDataBackup(backup({ [AGENT_SESSIONS_STORAGE_KEY]: JSON.stringify([b, b, { id: 'bad' }]) }));
  assert.equal(restored.chatSessionsAdded, 1);
  assert.deepEqual(restored.failedItems, [AGENT_SESSIONS_STORAGE_KEY]);
  assert.equal(updates, 1);
  browser.dispatchEvent(Object.assign(new Event('storage'), { key: AGENT_SESSIONS_STORAGE_KEY }));
  assert.equal(updates, 2);

  commitAgentSessions((current) => current.map((session) => session.id === mounted[0].id
    ? { ...session, title: '页面继续编辑' } : session));
  assert.deepEqual(loadAgentSessions().map(({ id }) => id), [a.id, b.id]);
  commitAgentSessions((current) => current.filter(({ id }) => id !== a.id));
  assert.deepEqual(loadAgentSessions().map(({ id }) => id), [b.id]);
  assert.equal(updates, 4);

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.equal(commitAgentSessions(() => [{
    ...b,
    messages: [{ id: 'new', role: 'assistant', content: '', createdAt: b.createdAt, toolTraces: [
      { id: 'trace', name: 'calculate', label: '排盘', status: 'success', argsText: '{}', payload: cyclic },
    ] }],
  }]), null);
  assert.equal(loadAgentSessions()[0].messages.length, 0);
});

test('备份仅计实际保留的档案和对话，配额错误按数据键报告', async () => {
  const cases = 'mingyu.v2.personal.cases';
  const compatibility = 'mingyu.v2.compatibility.records';
  const history = 'mingyu.v2.history.records';
  const theme = 'mingyu-theme-mode';
  const storage = createStorage([compatibility, history, theme]);
  storage.setItem(cases, JSON.stringify(Array.from({ length: 199 }, (_, id) => ({ id: String(id) }))));
  storage.setItem(AGENT_SESSIONS_STORAGE_KEY, JSON.stringify(Array.from({ length: 24 }, () => createEmptyAgentSession())));
  const summary = await importLocalDataBackupAsync(backup({
    [cases]: '[{"id":"a"},{"id":"b"}]',
    [compatibility]: '[{"id":"c"}]',
    [history]: '[{"id":"h","method":"tarot"}]',
    [AGENT_SESSIONS_STORAGE_KEY]: JSON.stringify([createEmptyAgentSession(), createEmptyAgentSession()]),
    [theme]: 'dark',
  }), storage);
  assert.equal(summary.personalCasesAdded, 1);
  assert.equal(summary.chatSessionsAdded, 1);
  assert.equal(summary.compatibilityAdded, 0);
  assert.equal(summary.historyAdded, 0);
  assert.equal(summary.settingsRestored, 0);
  assert.deepEqual(new Set(summary.failedItems), new Set([cases, compatibility, history, AGENT_SESSIONS_STORAGE_KEY, theme]));
  assert.equal(JSON.parse(storage.getItem(cases)!).length, 200);
  assert.equal(loadAgentSessions(storage).length, 25);
});

test('localStorage 中恢复的历史盘面在新增历史后仍可读取', async (t) => {
  const { storage } = useStorage(t);
  const history = 'mingyu.v2.history.records';
  const imported = { summary: { title: '原盘' }, data: { restored: true } };
  assert.equal((await importLocalDataBackupAsync(backup({
    [history]: JSON.stringify([{ id: 'restored-plot', method: 'tarot', result: imported }]),
  }))).historyAdded, 1);
  await saveDivinationRecord({ method: 'tarot', question: '新盘', inputJson: '{"new":true}', result: { data: { fresh: true } } });
  assert.equal(JSON.parse(storage.getItem(history)!)[1].id, 'restored-plot');
  assert.deepEqual(await loadDivinationRecordResult('restored-plot'), imported);
});

test('导入历史在同一 IndexedDB 事务提交写入与淘汰，中止不会更新镜像', async (t) => {
  const { storage } = useStorage(t);
  const history = 'mingyu.v2.history.records';
  const row = (id: string, updatedAt: string) => ({ id, method: 'tarot', createdAt: updatedAt, updatedAt });
  const meta = new Map(Array.from({ length: MAX_DIVINATION_RECORDS }, (_, index) => {
    const id = String(index);
    return [id, row(id, index ? '2024-01-01' : '2020-01-01')] as const;
  }));
  const results = new Map<string, unknown>([['0', { id: '0', result: 'old result' }]]);
  const operations: string[][] = [];
  let failDelete = true;

  const database = {
    transaction(stores: string[], mode: string) {
      assert.deepEqual(stores, [HISTORY_META_STORE, HISTORY_RESULT_STORE]);
      assert.equal(mode, 'readwrite');
      const stagedMeta = new Map(meta);
      const stagedResults = new Map(results);
      const steps: string[] = [];
      operations.push(steps);
      let aborted = false;
      const tx = {
        oncomplete() {},
        onabort() {},
        abort() { aborted = true; tx.onabort(); },
        objectStore(name: string) {
          const rows = name === HISTORY_META_STORE ? stagedMeta : stagedResults as Map<string, { id: string }>;
          return {
            getAll() {
              const request = { result: [...rows.values()], onsuccess() {} };
              queueMicrotask(() => {
                request.onsuccess();
                if (aborted) return;
                meta.clear();
                for (const [id, value] of stagedMeta) meta.set(id, value);
                results.clear();
                for (const [id, value] of stagedResults) results.set(id, value);
                tx.oncomplete();
              });
              return request;
            },
            put(value: ReturnType<typeof row>) { steps.push(`put:${name}`); rows.set(value.id, value); },
            delete(id: string) {
              steps.push(`delete:${name}`);
              if (failDelete && name === HISTORY_RESULT_STORE) throw new Error('abort transaction');
              rows.delete(id);
            },
          };
        },
      };
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', {
    open() {
      const request = { onsuccess() {}, result: database };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });

  const data = backup({ [history]: JSON.stringify([
    { ...row('new', '2025-01-01'), result: { summary: { title: '新记录' }, data: { id: 'new' } } },
    row('too-old', '2019-01-01'),
  ]) });
  const failed = await importLocalDataBackupAsync(data);
  assert.equal(failed.historyAdded, 0);
  assert.deepEqual(failed.failedItems, [history]);
  assert.equal(storage.getItem(history), null);
  assert.equal(meta.has('new'), false);
  assert.equal(results.has('0'), true);

  failDelete = false;
  const success = await importLocalDataBackupAsync(data);
  assert.equal(success.historyAdded, 1);
  assert.equal(meta.size, MAX_DIVINATION_RECORDS);
  assert.equal(meta.has('too-old'), false);
  assert.equal(results.has('0'), false);
  assert.equal(results.has('new'), true);
  assert.equal(JSON.parse(storage.getItem(history)!)[0].id, 'new');
  assert.deepEqual(operations[1], [
    `put:${HISTORY_META_STORE}`, `put:${HISTORY_RESULT_STORE}`,
    `delete:${HISTORY_META_STORE}`, `delete:${HISTORY_RESULT_STORE}`,
  ]);
});

test('实时结果必须与当前盘面和提示词请求同时匹配', () => {
  const old = { boardSignature: 'board-1', calculationKey: 'question-1', result: { ok: true }, payload: { question: '旧问题' }, prompt: '旧提示词', question: '旧问题' };
  assert.equal(currentLiveDivinationSnapshot(old, 'board-1', 'question-1', true), old);
  assert.equal(currentLiveDivinationSnapshot(old, 'board-2', 'question-1', true), null);
  assert.equal(currentLiveDivinationSnapshot(old, 'board-1', 'question-2', true), null);
  assert.equal(currentLiveDivinationSnapshot(old, 'board-1', 'question-1', false), null);
});

test('取消范围扫描隔离迟到的 worker 消息，取消补抽立即结束定时等待', async (t) => {
  let worker: TestWorker;
  class TestWorker {
    request: { id: number } | undefined;
    onmessage?: (event: { data: unknown }) => void;
    terminated = false;
    constructor() { worker = this; }
    postMessage(request: { id: number }) { this.request = request; }
    terminate() { this.terminated = true; }
    send(type: string, extra: object) { this.onmessage?.({ data: { id: this.request?.id, type, ...extra } }); }
  }
  setGlobal(t, 'window', {});
  setGlobal(t, 'Worker', TestWorker);
  const scan = new AbortController();
  let progresses = 0;
  const result = runRangeScanInBackground('astrolabe-range', {}, { signal: scan.signal, onProgress: () => { progresses++; } });
  worker!.send('progress', { completed: 1, total: 10 });
  scan.abort();
  worker!.send('progress', { completed: 2, total: 10 });
  worker!.send('result', { result: 'stale' });
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(progresses, 1);
  assert.equal(worker!.terminated, true);

  const batch = new AbortController();
  const wait = waitForCardBatch(batch.signal, 30_000);
  batch.abort();
  await wait;
  await waitForCardBatch(batch.signal, 30_000);
});

test('全局设置读取和导入逐字段回退，合法值和旧版闰月设置保留', (t) => {
  const { storage } = useStorage(t);
  const invalid = JSON.stringify({
    qimen: { juMethod: 'obsolete', feipanMode: 'all-fly' },
    ziwei: { fixLeap: false },
    astro: { houseSystem: 'unknown' },
    time: { defaultTimeStandard: 'invalid', defaultPlaceLongitude: 181, defaultPlaceLatitude: -40 },
    casting: { tarotReversalMode: 'wrong', tarotDeck: 'doubao' },
  });
  storage.setItem(GLOBAL_RULES_STORAGE_KEY, invalid);
  const expected = loadGlobalRules();
  assert.equal(expected.qimen.juMethod, DEFAULT_GLOBAL_RULES.qimen.juMethod);
  assert.equal(expected.qimen.feipanMode, 'all-fly');
  assert.equal(expected.ziwei.leapMonthMode, 'same');
  assert.equal(expected.astro.houseSystem, 'placidus');
  assert.equal(expected.time.defaultTimeStandard, 'beijing');
  assert.equal(expected.time.defaultPlaceLongitude, DEFAULT_GLOBAL_RULES.time.defaultPlaceLongitude);
  assert.equal(expected.time.defaultPlaceLatitude, -40);
  assert.equal(expected.casting.tarotReversalMode, DEFAULT_GLOBAL_RULES.casting.tarotReversalMode);
  assert.equal(expected.casting.tarotDeck, 'doubao');
  assert.equal(importLocalDataBackup(backup({ [GLOBAL_RULES_STORAGE_KEY]: invalid })).settingsRestored, 1);
  assert.deepEqual(JSON.parse(storage.getItem(GLOBAL_RULES_STORAGE_KEY)!), expected);
});

function createCacheStorage(): CacheStorage {
  const buckets = new Map<string, Map<string, Response>>();
  const requestKey = (request: RequestInfo | URL) => request instanceof Request ? request.url : String(request);
  return {
    async open(name) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        async put(request, response) { bucket.set(requestKey(request), response.clone()); },
        async match(request) { return bucket.get(requestKey(request))?.clone(); },
        async delete(request) { return bucket.delete(requestKey(request)); },
        async keys() { return [...bucket.keys()].map((url) => new Request(url)); },
      } as Cache;
    },
    async keys() { return [...buckets.keys()]; },
    async has(name) { return buckets.has(name); },
    async delete(name) { return buckets.delete(name); },
    async match(request) {
      for (const bucket of buckets.values()) {
        const response = bucket.get(requestKey(request));
        if (response) return response.clone();
      }
      return undefined;
    },
  };
}

const swOrigin = 'https://mingyu.example';
const workspaceShell = '<div id="v2-workspace-root"></div><script type="module" src="/assets/current.js"></script>';
const assetResponse = (body: string, mime: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': mime } });

function serviceWorker(cacheStorage: CacheStorage, fetcher: typeof fetch) {
  const listeners = new Map<string, (event: Record<string, unknown>) => void>();
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
    .replace("'__MINGYU_PRECACHE_ASSETS__'", "['/assets/current.js']"), {
    self: {
      location: { origin: swOrigin },
      clients: { async claim() {} },
      addEventListener: (type: string, handler: (event: Record<string, unknown>) => void) => listeners.set(type, handler),
    },
    caches: cacheStorage, URL, Response, fetch: fetcher, crypto: webcrypto, setTimeout, clearTimeout,
  });
  return {
    install() {
      let pending!: Promise<unknown>;
      listeners.get('install')!({ waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
      return pending;
    },
    fetch(path: string, destination: string) {
      let pending!: Promise<Response>;
      listeners.get('fetch')!({
        request: { method: 'GET', url: new URL(path, swOrigin).href, mode: destination === 'document' ? 'navigate' : 'no-cors', destination },
        respondWith: (promise: Promise<Response>) => { pending = promise; },
      });
      assert.ok(pending);
      return pending;
    },
  };
}

test('SW 拒绝缺件或 MIME 不符的核心壳，导航遇到 503 或非 HTML 使用有效缓存', async () => {
  for (const badResponse of [assetResponse('missing', 'application/javascript', 404), assetResponse('fallback', 'text/html')]) {
    const worker = serviceWorker(createCacheStorage(), async (input) => {
      const path = String(input);
      if (path === '/assets/current.js') return badResponse;
      if (path.endsWith('.png')) return assetResponse('icon', 'image/png');
      if (path.endsWith('.webmanifest')) return Response.json({});
      if (path.endsWith('.js')) return assetResponse('const ready = true;', 'application/javascript');
      return assetResponse(workspaceShell, 'text/html');
    });
    await assert.rejects(worker.install(), /current\.js/);
  }
  const cacheStorage = createCacheStorage();
  const worker = serviceWorker(cacheStorage, async (input) => {
    if (typeof input !== 'string') {
      return input.url.endsWith('/chart') ? assetResponse('上游错误', 'text/html', 503) : Response.json({});
    }
    if (input.endsWith('.png')) return assetResponse('icon', 'image/png');
    if (input.endsWith('.webmanifest')) return Response.json({});
    if (input.endsWith('.js')) return assetResponse('const ready = true;', 'application/javascript');
    return assetResponse(workspaceShell, 'text/html');
  });
  await worker.install();
  assert.equal(await (await worker.fetch('/chart', 'document')).text(), workspaceShell);
  assert.equal(await (await worker.fetch('/history', 'document')).text(), workspaceShell);
});

test('离线包逐项检查当前可读桶，旧版命中需复制后才计入', async () => {
  const storage = createCacheStorage();
  const manifest: PwaOfflineManifest = {
    version: '12345678', coreCount: 2, coreBytes: 20, characterCount: 0, characterBytes: 0,
    coreAssets: [{ url: '/assets/a.js', bytes: 10 }, { url: '/assets/b.js', bytes: 10 }], characterAssets: [],
  };
  const old = await storage.open('mingyu-v2-runtime-87654321');
  await old.put('/assets/a.js', assetResponse('old immutable', 'application/javascript'));
  const target = await storage.open('mingyu-v2-runtime-12345678');
  await target.put('/assets/b.js', assetResponse('wrong type', 'text/html'));
  assert.equal((await inspectOfflinePackStatus(manifest, storage)).coreCached, 0);
  const result = await downloadOfflinePack(manifest, 'core', undefined, {
    cacheStorage: storage,
    fetcher: async (input) => {
      assert.equal(input, '/assets/b.js');
      return assetResponse('new asset', 'text/javascript');
    },
  });
  assert.deepEqual(result, { downloaded: 1, skipped: 1, failed: 0 });
  await storage.delete('mingyu-v2-runtime-87654321');
  assert.equal(await (await target.match('/assets/a.js'))?.text(), 'old immutable');
  assert.equal((await inspectOfflinePackStatus(manifest, storage)).coreCached, 2);
});

test('PWA 只有预期的 waiting worker 接管确认后才刷新', async (t) => {
  const messages: unknown[] = [];
  let reloads = 0;
  const waiting = Object.assign(new EventTarget(), { state: 'installed', postMessage: (message: unknown) => messages.push(message) });
  const old = new EventTarget();
  const reg = Object.assign(new EventTarget(), { waiting });
  const service = Object.assign(new EventTarget(), { controller: old, register: async () => reg });
  const win = Object.assign(new EventTarget(), {
    location: { reload: () => { reloads++; } },
    setTimeout: () => { throw new Error('cannot schedule unconditional reload'); },
  });
  setGlobal(t, 'window', win);
  setGlobal(t, 'document', Object.assign(new EventTarget(), { readyState: 'complete' }));
  setGlobal(t, 'navigator', { serviceWorker: service });
  initPwaLifecycle({ isProd: true });
  await Promise.resolve();
  applyPwaUpdate();
  assert.deepEqual(messages, [{ type: 'SKIP_WAITING' }]);
  service.dispatchEvent(new Event('controllerchange'));
  assert.equal(reloads, 0);
  service.controller = waiting;
  service.dispatchEvent(new Event('controllerchange'));
  service.dispatchEvent(new Event('controllerchange'));
  assert.equal(reloads, 1);
});

test('远程清单按源保存且晚到请求无法覆盖，冷启动从 SW 读取缓存资产', async (t) => {
  useStorage(t);
  const cdn = 'https://assets.example';
  const other = 'https://other-assets.example';
  setGlobal(t, 'navigator', { onLine: true, serviceWorker: { controller: {} } });
  setCustomAssetOriginOverride(cdn);
  t.after(() => setCustomAssetOriginOverride(null));
  const cacheStorage = createCacheStorage();
  const first = deferred<Response>();
  const logo = '/divination-themes/aurora/logo.webp';
  const card = '/card-decks/tarot/doubao/000.webp';
  const hash = (data: string) => createHash('sha256').update(data).digest('hex').slice(0, 20);
  const file = (path: string, body: string) => ({ path, bytes: body.length, hash: hash(body) });
  const manifest = (label: string, body: string) => ({
    version: 1,
    skins: [{ id: 'aurora', label, swatches: ['#abc', '#123456', '#fafafa'],
      tokens: { light: { '--accent': '#ff00ff', '--accent-soft': '#fff;color:red', '--font-sans': 'url(https://bad.example/)' } } }],
    packages: {
      'theme:aurora': { fingerprint: hash(label), bytes: body.length, files: [
        file(logo, body), file('/divination-themes/aurora/../private.webp', body), file(card, body),
      ] },
      'deck:doubao': { fingerprint: hash(label), bytes: 4, files: [file(card, 'card')] },
    },
  });
  const slow = loadAssetManifest({ forceRefresh: true, fetcher: () => first.promise });
  const accepted = await loadAssetManifest({ forceRefresh: true, fetcher: async () => Response.json(manifest('最新', 'logo')) });
  first.resolve(Response.json(manifest('过期', 'old')));
  await slow;
  assert.equal(getRemoteSkins()[0].label, '最新');
  assert.deepEqual(getRemoteSkins()[0].tokens?.light, { '--accent': '#ff00ff' });
  assert.deepEqual(accepted?.packages['theme:aurora'].files.map(({ path }) => path), [logo]);
  assert.equal(await loadAssetManifest({ origin: 'http://assets.example' }), null);
  await loadAssetManifest({ origin: other, fetcher: async () => Response.json(manifest('其它源', 'else')) });
  assert.equal(getRemoteSkins()[0].label, '最新');

  const fetcher: typeof fetch = async (input) => assetResponse(String(input).includes('/logo.webp') ? 'logo' : 'card', 'image/webp');
  for (const id of ['theme:aurora', 'deck:doubao']) {
    assert.equal((await ensureAssetPackage(id, { cacheStorage, fetcher })).downloaded, 1);
  }
  const remoteBucket = await cacheStorage.open(ASSET_CACHE_NAME);
  assert.ok(await remoteBucket.match(`${cdn}${logo}?asset=${hash('logo')}`));
  await assert.rejects(ensureAssetPackage('theme:aurora', {
    cacheStorage: createCacheStorage(),
    fetcher: async () => assetResponse('fake', 'image/webp'),
  }), /校验失败/);
  setCustomAssetOriginOverride(other);
  assert.equal(getRemoteSkins()[0].label, '其它源');
  setCustomAssetOriginOverride(cdn);
  assert.equal(getRemoteSkins()[0].label, '最新');
  let network = 0;
  const worker = serviceWorker(cacheStorage, async () => { network++; throw new Error('offline'); });
  const logoUrl = getSkinLogoUrl('aurora')!;
  const cardUrl = getTarotCardImageUrl({ id: 1, name: '愚人' }, 'doubao');
  assert.match(logoUrl, /^\/_mingyu\/remote-image\?/);
  assert.equal(await (await worker.fetch(logoUrl, 'image')).text(), 'logo');
  assert.equal(await (await worker.fetch(cardUrl, 'image')).text(), 'card');
  assert.equal((await worker.fetch(cardUrl, 'script')).status, 404);
  assert.equal(network, 0);

  await warmAssetPackageInBackground('theme:missing', { cacheStorage, fetcher });
  await loadAssetManifest({ forceRefresh: true, fetcher: async () => Response.json({
    version: 1, packages: { 'theme:missing': {
      fingerprint: hash('retry'), bytes: 4, files: [file('/divination-themes/missing/logo.webp', 'logo')],
    } },
  }) });
  await warmAssetPackageInBackground('theme:missing', { cacheStorage, fetcher });
  assert.ok(await remoteBucket.match(`${cdn}/divination-themes/missing/logo.webp?asset=${hash('logo')}`));
});

test('品牌 HTML、浏览器配置和 API 文档采用同一解析，默认 OpenAPI 使用同源', (t) => {
  const brand = resolveBrandConfig({ VITE_APP_NAME: '甲<&"乙', VITE_APP_SLOGAN: '', VITE_APP_ORIGIN: 'https://brand.example/' });
  assert.equal(brand.appSlogan, '');
  assert.equal(brand.description, '甲<&"乙提供在线术数排盘与 AI 解读。');
  assert.equal(resolveApiOrigin('https://visited.example', brand), 'https://brand.example');
  assert.equal(resolveApiOrigin(undefined, { explicitAppOrigin: '' }), '/');
  assert.equal(resolveApiOrigin('https://visited.example', { explicitAppOrigin: '' }), 'https://visited.example');

  for (const [key, value] of Object.entries({
    VITE_APP_NAME: brand.appName, VITE_APP_FULL_NAME: brand.appFullName, VITE_APP_SLOGAN: '', VITE_APP_ORIGIN: brand.explicitAppOrigin,
  })) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => { if (original === undefined) delete process.env[key]; else process.env[key] = original; });
  }
  const config = viteConfig({ command: 'build', mode: 'production' });
  const plugin = config.plugins.find((item) => item && 'name' in item && item.name === 'mingyu-brand-config');
  assert.ok(plugin && typeof plugin.transformIndexHtml === 'function');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const html = plugin.transformIndexHtml(index);
  assert.match(html, /<title>甲&lt;&amp;"乙<\/title>/);
  assert.match(html, /content="甲&lt;&amp;&quot;乙提供在线术数排盘与 AI 解读。"/);
  const runtime = JSON.parse(config.define.__MINGYU_BRAND_CONFIG__);
  assert.equal(runtime.description, brand.description);
  assert.equal(runtime.explicitAppOrigin, brand.explicitAppOrigin);

  const api = generateOpenApiDocument(resolveApiOrigin(undefined, runtime));
  assert.equal(api.servers[0].url, 'https://brand.example');
  assert.equal(generateOpenApiDocument().servers[0].url, '/');
  assert.deepEqual(api.security, [{}, { bearerAuth: [] }]);
  for (const path of ['/api/health', '/api/methods', '/api/schema', '/api/prompts'] as const) {
    assert.ok(api.paths[path].get.responses['401']);
  }
  const md = generateApiDocsMarkdown(api.servers[0].url);
  assert.match(md, /https:\/\/brand\.example\/openapi\.json/);
  assert.match(md, new RegExp(`全部 ${methodIds.length} 种术数方法`));
  assert.match(md, /"full" \\\| "compact"/);
  assert.doesNotMatch(md, /your-mingyu-domain\.example|全量 42/);
  assert.match(generateApiDocsHtml(api.servers[0].url), /const configuredOrigin = "https:\/\/brand\.example"/);
});
