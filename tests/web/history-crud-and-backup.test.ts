import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  HISTORY_DB_VERSION, HISTORY_META_STORE, HISTORY_RESULT_STORE, isHistoryTombstoneRow,
} from '../../src/web/workspace/history-db';
import {
  openHistoryDb, readAllHistoryRecordsFromDb, readHistoryRecordWithResultFromDb, updateHistoryBatchInDb,
} from '../../src/web/workspace/history-tx';
import {
  createDefaultPersonalCase, deleteDivinationRecord, ensureDivinationHistoryReady, importDivinationRecords,
  loadDivinationRecordResult, loadDivinationRecordResultAtRevision, saveDivinationRecord, savePersonalCase, togglePersonalCasePin, upsertCompatibilityRecord,
} from '../../src/web/workspace/cases-store';
import { COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY, encodeBackupPayload, MAX_COMPATIBILITY_RECORDS, PERSONAL_CASES_STORAGE_KEY } from '../../src/web/workspace/history-codec';
import { buildLocalDataBackupAsync, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import {
  activateWebAiProfile, getActiveWebAiProfileId, loadWebAiProfiles, readWebAiConfig, saveWebAiProfile, WEB_AI_STORAGE_KEYS, writeWebAiConfig,
} from '../../src/web/web-ai';
import {
  AGENT_SESSIONS_STORAGE_KEY, commitAgentSessions, createEmptyAgentSession, loadAgentSessions,
  MAX_STORED_SESSIONS, mergeAgentSessions,
} from '../../src/web/web-agent-storage';
import { createDefaultHouseProfile, loadHouseProfilesStore, openImageDatabase, PROFILES_STORAGE_KEY, saveHouseProfilesStore } from '../../src/app/components/fengshui/fengshui-store';
import { buildFortuneCacheKey, readCachedHomeFortunePreview } from '../../src/app/hooks/fortune-cache';
import { DAILY_HEXAGRAM_STORAGE_KEY, writeTodayDailyHexagram } from '../../src/app/components/fortune/fortune-storage';
import {
  removeStoredSingleReading, saveStoredSingleReading, SINGLE_READINGS_STORAGE_KEY,
} from '../../src/app/components/single-reading-storage';
import { loadExternalAiQuickJumpSettings, saveExternalAiQuickJumpSettings } from '../../src/web/external-ai-share';
import {
  loadLocalRouterPreferences, recordLocalRouterMethodChoice, ROUTER_METHOD_COUNTS_KEY, ROUTER_SETTINGS_STORAGE_KEY,
} from '../../src/router-model/local-preferences';
import { COMPAT_SYSTEMS_STORAGE_KEY, HECAN_STORAGE_KEY } from '../../src/web/workspace/system-preference-keys';
import { loadGlobalRules, patchGlobalTimeRules } from '../../src/web/web-settings';

const version = '2025-02-01T12:00:00.000Z';
const record = (id: string) => ({
  id, method: 'tarot' as const, question: '近期行动方向', inputJson: '{}', createdAt: version, updatedAt: version,
});
const plot = { data: { cards: ['世界'] } };

function setGlobal(t: TestContext, name: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function memoryStorage(t: TestContext) {
  const values = new Map<string, string>();
  let reject: string | undefined;
  const storage: Storage = {
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (key === reject) throw new DOMException('quota', 'QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key) => { values.delete(key); },
    clear: () => values.clear(),
  };
  const browser = Object.assign(new EventTarget(), { localStorage: storage, navigator: {} });
  setGlobal(t, 'localStorage', storage);
  setGlobal(t, 'window', browser);
  setGlobal(t, 'indexedDB', undefined);
  return { storage, browser, rejectWritesTo: (key?: string) => { reject = key; } };
}

function finishRequest<T>(result: T) {
  const request = { result, onsuccess() {}, onerror() {} };
  queueMicrotask(() => request.onsuccess());
  return request;
}

function memoryHistoryDb(t: TestContext) {
  type Row = { id: string } & Record<string, unknown>;
  const metadata = new Map<string, Row>();
  const originals = new Map<string, Row>();
  const stores = new Map([[HISTORY_META_STORE, metadata], [HISTORY_RESULT_STORE, originals]]);
  const flags = { failTransactions: false, closedTransactions: 0, opened: 0, closed: 0, beforeWrite: () => {} };
  const transactions: string[][] = [];
  setGlobal(t, 'indexedDB', {
    open(_name: string, schemaVersion: number) {
      assert.equal(schemaVersion, HISTORY_DB_VERSION);
      flags.opened++;
      return finishRequest({
        close: () => { flags.closed++; },
        transaction(names: string | string[], mode: IDBTransactionMode) {
          if (flags.closedTransactions > 0) {
            flags.closedTransactions--;
            throw new DOMException('The database connection is closing.', 'InvalidStateError');
          }
          if (flags.failTransactions) throw new DOMException('Storage failed', 'UnknownError');
          transactions.push(Array.isArray(names) ? names : [names]);
          if (mode === 'readwrite') flags.beforeWrite();
          const staged = new Map([...stores].map(([key, rows]) => [key, new Map(rows)]));
          let aborted = false;
          const tx = {
            oncomplete() {},
            onabort() {},
            abort() { aborted = true; tx.onabort(); },
            objectStore(name: string) {
              const target = staged.get(name)!;
              return {
                getAll: () => finishRequest([...target.values()]),
                get: (id: string) => finishRequest(target.get(id)),
                put: (row: Row) => target.set(row.id, row),
                delete: (id: string) => target.delete(id),
              };
            },
          };
          setImmediate(() => {
            if (aborted) return;
            if (mode === 'readwrite') {
              for (const [key, rows] of staged) {
                const target = stores.get(key)!;
                target.clear();
                for (const [id, row] of rows) target.set(id, row);
              }
            }
            tx.oncomplete();
          });
          return tx;
        },
      });
    },
  });
  return { metadata, originals, flags, transactions };
}

test('历史打开超时释放缓存，迟到连接被关闭', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let late: { onsuccess?: () => void; result: { close(): void } } | undefined;
  let closed = 0;
  const db = { close() {} };
  let attempts = 0;
  setGlobal(t, 'indexedDB', {
    open() {
      if (++attempts === 1) return late = { result: { close: () => { closed++; } } };
      return finishRequest(db);
    },
  });
  const first = openHistoryDb();
  assert.strictEqual(openHistoryDb(), first);
  t.mock.timers.tick(5000);
  assert.equal(await first, null);
  assert.strictEqual(await openHistoryDb(), db);
  late?.onsuccess?.();
  assert.equal(closed, 1);
  assert.strictEqual(await openHistoryDb(), db);
});

test('历史读写遇到关闭连接最多重开一次，配对读取校验双表修订并兼容旧原盘', async (t) => {
  memoryStorage(t);
  const { metadata, originals, flags, transactions } = memoryHistoryDb(t);
  metadata.set('one', record('one'));
  originals.set('one', { id: 'one', updatedAt: '1999-01-01', result: plot });
  flags.closedTransactions = 1;
  assert.equal((await readAllHistoryRecordsFromDb())?.length, 1);
  assert.equal(flags.opened, 2);
  assert.equal(flags.closed, 1);
  assert.equal((await readHistoryRecordWithResultFromDb('one'))?.result, undefined);
  assert.deepEqual(transactions.at(-1), [HISTORY_META_STORE, HISTORY_RESULT_STORE]);
  originals.set('one', { id: 'one', result: plot });
  assert.deepEqual(await loadDivinationRecordResultAtRevision('one', version), plot);
  assert.equal(await loadDivinationRecordResultAtRevision('one', 'stale'), undefined);
  flags.closedTransactions = 2;
  assert.equal(await updateHistoryBatchInDb(() => ({ entries: [], deleteIds: [], result: true })), null);
  assert.equal(flags.opened, 3);
});

test('显式删除落双表事务，旧镜像、自动保存和显式导入都不能复活同一 ID', async (t) => {
  const { storage } = memoryStorage(t);
  const { metadata, originals } = memoryHistoryDb(t);
  const row = { ...record('removed'), result: plot };
  assert.ok(await saveDivinationRecord(row));
  await deleteDivinationRecord(row.id);
  assert.ok(isHistoryTombstoneRow(metadata.get(row.id)));
  assert.equal(originals.has(row.id), false);
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([row]));
  assert.deepEqual(await ensureDivinationHistoryReady(true), []);
  assert.equal(await loadDivinationRecordResult(row.id), undefined);
  assert.equal(await saveDivinationRecord({ ...row, requireExisting: true }), null);
  assert.equal((await importDivinationRecords([row], storage)).added, 0);
  assert.equal((await buildLocalDataBackupAsync(storage)).historyWithoutOriginal, 0);
});

test('数据库打开失败时只清理已确认本地独有的记录，JSON 编码错误保留原盘', async (t) => {
  const { storage } = memoryStorage(t);
  const local = await saveDivinationRecord({ ...record('local'), result: plot });
  assert.ok(local);
  const mirrored = { ...record('mirrored'), mirrored: true };
  const rows = JSON.parse(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY)!);
  storage.setItem(DIVINATION_RECORDS_STORAGE_KEY, JSON.stringify([...rows, mirrored]));
  setGlobal(t, 'indexedDB', { open() { throw new DOMException('denied', 'SecurityError'); } });
  assert.deepEqual((await deleteDivinationRecord(local.id)).map(({ id }) => id), ['mirrored']);
  assert.deepEqual((await deleteDivinationRecord(mirrored.id)).map(({ id }) => id), ['mirrored']);
  const cyclic: { data?: unknown } = {};
  cyclic.data = cyclic;
  assert.equal(await saveDivinationRecord({ ...record('cycle'), result: cyclic }), null);
  assert.equal(await saveDivinationRecord({ ...record('local'), result: plot }), null);
});

test('备份预检失败和历史事务失败都发生在档案或设置落盘前', async (t) => {
  const { storage } = memoryStorage(t);
  const { flags } = memoryHistoryDb(t);
  const args = {
    [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify([createDefaultPersonalCase({ id: 'backup-case' })]),
    'mingyu-theme-mode': 'dark',
  };
  const restore = (history: string) => importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
    ...args, [DIVINATION_RECORDS_STORAGE_KEY]: history,
  })), storage);
  assert.deepEqual((await restore('[{}]')).failedItems, [DIVINATION_RECORDS_STORAGE_KEY]);
  flags.failTransactions = true;
  assert.deepEqual((await restore(JSON.stringify([{ ...record('backup'), result: plot }]))).failedItems, [DIVINATION_RECORDS_STORAGE_KEY]);
  assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), null);
  assert.equal(storage.getItem('mingyu-theme-mode'), null);
});

test('备份覆盖新键，导出标明缺少原盘，并报告同 ID 的不同原盘', async (t) => {
  const { storage } = memoryStorage(t);
  const { metadata } = memoryHistoryDb(t);
  const house = createDefaultHouseProfile({ id: 'test-house' });
  const reading = { key: 'prompt', model: 'local', updatedAt: version, messages: [{ role: 'assistant', content: '解读' }] };
  const items = {
    [PROFILES_STORAGE_KEY]: JSON.stringify({ version: 1, activeId: house.id, profiles: [house] }),
    [SINGLE_READINGS_STORAGE_KEY]: JSON.stringify([reading]),
    [COMPAT_SYSTEMS_STORAGE_KEY]: '["bazi-synastry"]',
    [HECAN_STORAGE_KEY]: '["bazi"]',
    [ROUTER_SETTINGS_STORAGE_KEY]: '{"learnFromHistory":true}',
    [ROUTER_METHOD_COUNTS_KEY]: JSON.stringify({ counts: { tarot: 2 }, updatedAt: version }),
    [DAILY_HEXAGRAM_STORAGE_KEY]: JSON.stringify({ date: '2025-02-01', name: '乾', drawnAt: 1, promptText: '' }),
  };
  for (const [key, value] of Object.entries(items)) storage.setItem(key, value);
  assert.ok(await saveDivinationRecord({ ...record('full'), result: plot }));
  metadata.set('metadata-only', record('metadata-only'));
  const payload = await buildLocalDataBackupAsync(storage);
  assert.equal(payload.historyWithoutOriginal, 1);
  for (const key of Object.keys(items)) assert.equal(payload.items[key], items[key as keyof typeof items]);
  const conflicting = await importDivinationRecords([{ ...record('full'), result: { data: { cards: ['星星'] } } }], storage);
  assert.equal(conflicting.conflicts, 1);
  assert.deepEqual(await loadDivinationRecordResult('full'), plot);
  storage.clear();
  const restored = await importLocalDataBackupAsync(JSON.stringify(payload), storage);
  assert.deepEqual(restored.failedItems, []);
  for (const key of Object.keys(items)) assert.notEqual(storage.getItem(key), null);
});

test('对话满额拒绝新增，备份的同 ID 分支另存并可重复导入', (t) => {
  const { storage } = memoryStorage(t);
  const full = Array.from({ length: MAX_STORED_SESSIONS }, () => createEmptyAgentSession());
  commitAgentSessions(() => full, storage);
  const before = storage.getItem(AGENT_SESSIONS_STORAGE_KEY);
  assert.deepEqual(commitAgentSessions((current) => [createEmptyAgentSession(), ...current], storage), { capacityExceeded: true });
  assert.equal(storage.getItem(AGENT_SESSIONS_STORAGE_KEY), before);
  commitAgentSessions((current) => current.slice(0, -1), storage);
  const edited = { ...full[0]!, messages: [{ id: 'message', role: 'user', content: '补充问题', createdAt: version }] };
  assert.deepEqual(mergeAgentSessions([edited], storage), { added: 1, failed: false });
  assert.deepEqual(mergeAgentSessions([edited], storage), { added: 0, failed: false });
  assert.equal(loadAgentSessions(storage).find(({ id }) => id === edited.id)?.messages.length, 0);
  assert.equal(loadAgentSessions(storage).find(({ id }) => id !== edited.id && id.startsWith('agent-import_'))?.messages[0]?.content, '补充问题');
});

test('档案编辑合并置顶与独立字段，同字段冲突拒绝，合盘新增满额时保留原记录', (t) => {
  const { storage } = memoryStorage(t);
  const base = savePersonalCase({ name: '原名', year: '1990' });
  togglePersonalCasePin(base.id);
  const renamed = savePersonalCase({ ...base, name: '新名' }, base.id, base);
  assert.equal(renamed.pinned, true);
  assert.equal(renamed.name, '新名');
  assert.throws(() => savePersonalCase({ ...base, name: '另一名字' }, base.id, base), /已被其他标签页修改/);
  const compat = upsertCompatibilityRecord(renamed, { name: '另一方' });
  const full = JSON.stringify(Array.from({ length: MAX_COMPATIBILITY_RECORDS }, (_, index) => ({ ...compat, id: `pair-${index}` })));
  storage.setItem(COMPATIBILITY_RECORDS_STORAGE_KEY, full);
  assert.throws(() => upsertCompatibilityRecord(renamed, { name: '第三人' }), /容量上限/);
  assert.equal(storage.getItem(COMPATIBILITY_RECORDS_STORAGE_KEY), full);
});

test('AI 配置在凭据写入中途失败时保留原方案，期间读取也保持同一修订', (t) => {
  const { storage } = memoryStorage(t);
  const first = saveWebAiProfile({ id: 'first', baseUrl: 'https://first.example/v1', apiKey: 'first-key', model: 'first-model' });
  const second = saveWebAiProfile({ id: 'second', baseUrl: 'https://second.example/v1', apiKey: 'second-key', model: 'second-model' });
  const setItem = storage.setItem.bind(storage);
  t.mock.method(storage, 'setItem', (key: string, value: string) => {
    if (key === WEB_AI_STORAGE_KEYS.credentials && value.includes('first-key')) {
      assert.equal(readWebAiConfig().apiKey, second.apiKey);
      assert.equal(getActiveWebAiProfileId(), second.id);
      throw new DOMException('quota', 'QuotaExceededError');
    }
    setItem(key, value);
  });
  assert.throws(() => activateWebAiProfile(first.id), /未保存/);
  assert.equal(getActiveWebAiProfileId(), second.id);
  assert.equal(readWebAiConfig().apiKey, second.apiKey);
  assert.equal(loadWebAiProfiles().length, 2);
});

test('阳宅逐行解码且拒绝覆盖坏数据，打开期取消会关闭迟到连接', async (t) => {
  const { storage } = memoryStorage(t);
  const raw = JSON.stringify({ version: 1, activeId: 'house-1', profiles: [null, createDefaultHouseProfile({ id: 'house-1' })] });
  storage.setItem(PROFILES_STORAGE_KEY, raw);
  const store = loadHouseProfilesStore();
  assert.equal(store.readFailed, true);
  assert.deepEqual(store.profiles.map(({ id }) => id), ['house-1']);
  assert.equal(saveHouseProfilesStore(store), false);
  assert.equal(storage.getItem(PROFILES_STORAGE_KEY), raw);
  let closed = 0;
  const request = { result: { close: () => { closed++; } }, onsuccess() {} };
  setGlobal(t, 'indexedDB', { open: () => request });
  const controller = new AbortController();
  const pending = openImageDatabase(controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  request.onsuccess();
  assert.equal(closed, 1);
});

test('置顶不改变运势指纹，受限存储安全降级，偏好计数可在配额恢复后补写', async (t) => {
  const { browser, storage, rejectWritesTo } = memoryStorage(t);
  const person = createDefaultPersonalCase({ id: 'person', year: '1990' });
  const params = { scope: 'daily' as const, year: 2025, month: 2, day: 1, selectedCase: person };
  const stable = buildFortuneCacheKey(params);
  assert.equal(stable, buildFortuneCacheKey({ ...params, selectedCase: { ...person, updatedAt: version, pinned: true } }));
  assert.notEqual(stable, buildFortuneCacheKey({ ...params, selectedCase: { ...person, day: '12' } }));
  assert.notEqual(stable, buildFortuneCacheKey(params, person.updatedAt));

  Object.defineProperty(browser, 'localStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
  t.after(() => descriptor
    ? Object.defineProperty(globalThis, 'sessionStorage', descriptor)
    : Reflect.deleteProperty(globalThis, 'sessionStorage'));
  assert.equal(readCachedHomeFortunePreview(stable), null);
  const defaults = loadExternalAiQuickJumpSettings();
  assert.deepEqual(saveExternalAiQuickJumpSettings({ ...defaults, enabled: !defaults.enabled }), defaults);
  assert.equal(writeTodayDailyHexagram({ date: '2025-02-01', name: '乾', drawnAt: 1, promptText: '' }), false);
  Object.defineProperty(browser, 'localStorage', { configurable: true, value: storage });

  const reading = { key: 'test', model: 'local', updatedAt: version, messages: [{ role: 'assistant' as const, content: '已保存' }] };
  assert.equal(saveStoredSingleReading(reading), true);
  rejectWritesTo(SINGLE_READINGS_STORAGE_KEY);
  assert.equal(removeStoredSingleReading(reading.key), false);
  assert.equal(saveStoredSingleReading({ ...reading, key: 'another' }), false);
  assert.deepEqual(JSON.parse(storage.getItem(SINGLE_READINGS_STORAGE_KEY)!), [reading]);

  rejectWritesTo(ROUTER_METHOD_COUNTS_KEY);
  assert.equal(await recordLocalRouterMethodChoice('tarot'), false);
  rejectWritesTo();
  assert.equal(await recordLocalRouterMethodChoice('tarot'), true);
  assert.equal(loadLocalRouterPreferences().counts.tarot, 2);
  await Promise.all([patchGlobalTimeRules({ defaultPlaceDisplayName: '北京' }), patchGlobalTimeRules({ defaultTimeStandard: 'true-solar' })]);
  assert.equal(loadGlobalRules().time.defaultPlaceDisplayName, '北京');
  assert.equal(loadGlobalRules().time.defaultTimeStandard, 'true-solar');

  storage.setItem('mingyu.v2.ai.pendingWrite', '{broken-json');
  assert.doesNotThrow(() => readWebAiConfig());
  assert.equal(writeWebAiConfig({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm' }), true);
  assert.equal(storage.getItem('mingyu.v2.ai.pendingWrite'), null);
});
