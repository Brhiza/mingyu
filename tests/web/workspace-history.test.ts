import { test, type TestContext, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteDivinationRecord,
  extractSummaryTitleFromResult,
  hasRenderableDivinationResult,
  importDivinationRecords,
  loadDivinationRecordResult,
  loadDivinationRecords,
  MAX_DIVINATION_RECORDS,
  saveDivinationRecord,
  upsertCompatibilityRecord,
  upsertPersonalCase,
  createDefaultPersonalCase,
  ensureDivinationHistoryReady,
  loadDivinationRecordResultAtRevision,
  savePersonalCase,
  togglePersonalCasePin,
  loadPersonalCases,
} from '../../src/web/workspace/cases-store';
import { registerHooks } from 'node:module';
import { createAsyncGeneration } from '../../src/lib/async-generation';
import { calculate } from '../../src/core';
import { buildLocalDataBackupAsync, importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import {
  DIVINATION_RECORDS_STORAGE_KEY,
  ACTIVE_CASE_ID_STORAGE_KEY,
  COMPATIBILITY_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  MAX_COMPATIBILITY_RECORDS,
  decodeBaziReverseSource,
  decodePersonalCase,
  ensureCaseLocationResolverLoaded,
} from '../../src/web/workspace/case-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE, HISTORY_DB_VERSION, isHistoryTombstoneRow } from '../../src/web/workspace/history-db';
import { encodeBackupPayload } from '../../src/web/workspace/workspace-migrations';
import { openHistoryDb, readAllHistoryRecordsFromDb, readHistoryRecordWithResultFromDb, updateHistoryBatchInDb } from '../../src/web/workspace/history-tx';
import {
  activateWebAiProfile,
  getActiveWebAiProfileId,
  loadWebAiProfiles,
  readWebAiConfig,
  saveWebAiProfile,
  WEB_AI_STORAGE_KEYS,
  writeWebAiConfig,
} from '../../src/web/web-ai';
import {
  AGENT_SESSIONS_STORAGE_KEY,
  commitAgentSessions,
  createEmptyAgentSession,
  loadAgentSessions,
  MAX_STORED_SESSIONS,
  mergeAgentSessions,
} from '../../src/web/web-agent-storage';
import {
  createDefaultHouseProfile,
  loadHouseProfilesStore,
  openImageDatabase,
  PROFILES_STORAGE_KEY,
  saveHouseProfilesStore,
} from '../../src/app/components/fengshui/fengshui-store';
import { buildFortuneCacheKey, readCachedHomeFortunePreview, ensureFortunePrompt, loadFortuneDataOnly } from '../../src/app/hooks/fortune-cache';
import { DAILY_HEXAGRAM_STORAGE_KEY, writeTodayDailyHexagram } from '../../src/web/workspace/fortune-storage';
import { removeStoredSingleReading, saveStoredSingleReading, SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import { loadExternalAiQuickJumpSettings, saveExternalAiQuickJumpSettings } from '../../src/web/external-ai-share';
import {
  loadLocalRouterPreferences,
  recordLocalRouterMethodChoice,
  ROUTER_METHOD_COUNTS_KEY,
  ROUTER_SETTINGS_STORAGE_KEY,
} from '../../src/router-model/local-preferences';
import { COMPAT_SYSTEMS_STORAGE_KEY, HECAN_STORAGE_KEY } from '../../src/web/workspace/system-preference-keys';
import { loadGlobalRules, patchGlobalTimeRules, DEFAULT_GLOBAL_RULES } from '../../src/web/web-settings';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildInitialRangeSeed, prepareRangeScanPayload } from '../../src/app/components/BirthRangeScanPanel';
import { buildMarkdownExport } from '../../src/app/components/SingleChartAiPanel';
import { restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';
import { loadResultSnapshot, parseWorkspaceLocation, saveResultSnapshot } from '../../src/app/workspace-router';
import { BROWSER_CHARACTER_SHARD_LIMIT, browserCharacterShard } from '../../src/data/loaders/character-data';
import { validatePersonalCase } from '../../src/web/workspace/case-birth';
import { buildPersonalResultPayload } from '../../src/app/components/result/calculate-result';
import { buildTimeReverseCandidatePatch, computeTimeReverseCandidates } from '../../src/web/workspace/time-reverse';
import { runRangeScanInBackground } from '../../src/workers/range-runner';

describe("history storage", () => {
  function installMemoryLocalStorage() {
    const map = new Map<string, string>();
    const mockStorage: Storage = {
      get length() {
        return map.size;
      },
      clear() {
        map.clear();
      },
      getItem(key: string) {
        return map.has(key) ? map.get(key)! : null;
      },
      key(index: number) {
        return Array.from(map.keys())[index] ?? null;
      },
      removeItem(key: string) {
        map.delete(key);
      },
      setItem(key: string, value: string) {
        map.set(key, String(value));
      },
    };
    (globalThis as unknown as { localStorage?: Storage }).localStorage = mockStorage;
    return mockStorage;
  }

  test('extractSummaryTitleFromResult 与 hasRenderableDivinationResult 正确处理边界', () => {
    assert.equal(extractSummaryTitleFromResult(undefined), undefined);
    assert.equal(extractSummaryTitleFromResult({ summary: { title: '  乾为天 → 天风姤  ' } }), '乾为天 → 天风姤');
    assert.equal(extractSummaryTitleFromResult({ summary: { title: '   ' } }), undefined);

    assert.equal(hasRenderableDivinationResult(undefined), false);
    assert.equal(hasRenderableDivinationResult({}), false);
    assert.equal(hasRenderableDivinationResult({ summary: { title: '仅有标题' } }), false);
    assert.equal(hasRenderableDivinationResult({ data: { pal: 1 } }), true);
    assert.equal(hasRenderableDivinationResult({ prompt: { text: '解盘提示词' } }), true);
  });

  test('saveDivinationRecord 保留摘要与本地盘面、按 id/内容去重并突破 100 条限制', async () => {
    const storage = installMemoryLocalStorage();
    assert.equal(MAX_DIVINATION_RECORDS, 5000);

    const first = await saveDivinationRecord({
      type: 'divination',
      method: 'qimen',
      question: '今天工作如何',
      inputJson: JSON.stringify({ question: '今天工作如何', qimen: { scope: 'hour' } }),
      result: {
        summary: { title: '阴遁三局 · 值符天冲' },
        data: { bigArray: new Array(200).fill('payload-data') },
        prompt: { text: '完整奇门提示词' },
      },
    });

    assert.ok(first);
    assert.equal(first.summaryTitle, '阴遁三局 · 值符天冲');
    assert.equal('result' in first, false);

    const cachedResult = await loadDivinationRecordResult(first.id);
    assert.equal(hasRenderableDivinationResult(cachedResult), true);

    // 用同一 id 更新问题，createdAt 应保留，summaryTitle 也保留
    const updated = await saveDivinationRecord({
      id: first.id,
      type: 'divination',
      method: 'qimen',
      question: '更新后的奇门问题',
      inputJson: JSON.stringify({ question: '更新后的奇门问题', qimen: { scope: 'hour' } }),
      result: {
        summary: { title: '阴遁三局 · 值符天冲' },
        data: { updated: true },
      },
    });
    assert.ok(updated);
    assert.equal(updated.id, first.id);
    assert.equal(updated.createdAt, first.createdAt);
    assert.equal(loadDivinationRecords().length, 1);

    // 连续写入超过 100 条（155 条），不应触发旧版 100 条截断
    for (let i = 0; i < 154; i++) {
      await saveDivinationRecord({
        type: 'divination',
        method: 'liuyao',
        question: `批量测算-${i}`,
        inputJson: JSON.stringify({ idx: i }),
        result: { summary: { title: `卦象-${i}` }, data: { idx: i } },
      });
    }

    const all = loadDivinationRecords();
    assert.equal(all.length, 155);

    const rawLs = JSON.parse(storage.getItem('mingyu.v2.history.records') ?? '[]') as Array<Record<string, unknown>>;
    assert.deepEqual(rawLs.find((item) => item.id === first.id)?.result, {
      summary: { title: '阴遁三局 · 值符天冲' }, data: { updated: true },
    });
    assert.equal(rawLs.every((item) => 'result' in item), true);

    // merge 去重 + delete
    const added = (await importDivinationRecords([
      { id: first.id, method: 'qimen', question: '重复ID应跳过', inputJson: '{}' },
      { id: 'imported-1', method: 'tarot', question: '导入塔罗', inputJson: '{"tarot":{}}', summaryTitle: '愚人' },
    ])).added;
    assert.equal(added, 1);
    assert.equal(loadDivinationRecords().length, 156);

    const afterDel = await deleteDivinationRecord('imported-1');
    assert.equal(afterDel.length, 155);
  });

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

  describe('history capacity and restore', () => {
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
      const local = await importLocalDataBackupAsync(data, storage);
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

    test('IndexedDB 单源下重复同盘替换与旧本地记录迁移后删除生效', async (t) => {
      const storage = memoryStorage(t);
      const old = row('old');
      const { db, meta, results } = memoryHistoryDb(t, [old]);
      results.set('old', { id: 'old', result: plot('old') });
      db.failWrites = true;
      assert.equal(await saveDivinationRecord({ ...old, id: 'failed-save', result: plot('old') }), null);
      assert.equal(storage.getItem(historyKey), null);

      db.failWrites = false;
      storage.setItem(historyKey, JSON.stringify([{ ...row('legacy-extra'), fullResult: plot('legacy-extra') }]));
      const saved = await saveDivinationRecord({ ...old, id: 'replacement', result: plot('old') });
      assert.equal(saved?.id, 'replacement');
      assert.equal(meta.has('old'), false);
      assert.equal(await loadDivinationRecordResult('old'), undefined);
      assert.deepEqual(await loadDivinationRecordResult('replacement'), plot('old'));
      assert.equal(storage.getItem(historyKey), null);
      const exported = JSON.parse((await buildLocalDataBackupAsync(storage)).items[historyKey]);
      assert.deepEqual(exported.map(({ id }: { id: string }) => id).sort(), ['legacy-extra', 'replacement']);

      const visible = await deleteDivinationRecord('legacy-extra');
      assert.equal(Object.hasOwn(meta.get('legacy-extra')!, 'tombstoned'), true);
      assert.deepEqual(visible.map(({ id }) => id), ['replacement']);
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
  });
});

describe("history crud and backup", () => {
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

  test('显式删除落双表事务，旧镜像迁移、自动保存和显式导入都不能复活同一 ID', async (t) => {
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

  test('数据库打开失败时拒绝保存和删除而不写脏镜像，JSON 编码错误保留原盘', async (t) => {
    const { storage } = memoryStorage(t);
    const local = await saveDivinationRecord({ ...record('local'), result: plot });
    assert.ok(local);
    const before = storage.getItem(DIVINATION_RECORDS_STORAGE_KEY);
    setGlobal(t, 'indexedDB', { open() { throw new DOMException('denied', 'SecurityError'); } });
    assert.deepEqual((await deleteDivinationRecord(local.id)).map(({ id }) => id), ['local']);
    const cyclic: { data?: unknown } = {};
    cyclic.data = cyclic;
    assert.equal(await saveDivinationRecord({ ...record('cycle'), result: cyclic }), null);
    assert.equal(await saveDivinationRecord({ ...record('after-error'), result: plot }), null);
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), before);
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
});

describe("person drafts and history integrity", () => {
  function memoryStorage(): Storage {
    const values = new Map<string, string>();
    return {
      get length() { return values.size; },
      key: (index) => [...values.keys()][index] ?? null,
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
      removeItem: (key) => { values.delete(key); },
      clear: () => values.clear(),
    };
  }

  function setGlobal(t: TestContext, key: string, value: unknown) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, key, prev);
      else Reflect.deleteProperty(globalThis, key);
    });
  }

  const pillars = { year: '庚午', month: '辛巳', day: '庚辰', hour: '己卯' };
  const source = { pillars, intervalStart: '1990-05-15 05:00:00', intervalEnd: '1990-05-15 07:00:00' };
  const historyKey = DIVINATION_RECORDS_STORAGE_KEY;

  test('四柱逆推校验适用于旧版字符串和当前对象，坏备份拒绝导入，本机仍可编辑', async () => {
    for (const broken of [{}, { ...source, pillars: { ...pillars, hour: '甲丑' } },
      { ...source, intervalStart: '1990-02-30 05:00:00' },
      { ...source, intervalEnd: source.intervalStart }]) {
      assert.equal(decodeBaziReverseSource(broken), null);
    }
    const storage = memoryStorage();
    const legacy = { id: 'legacy', input: { birthReverseSource: JSON.stringify(source) } };
    const legacyWithZone = { id: 'legacy-zone', input: { birthReverseSource: JSON.stringify({
      ...source, timezone: 'Asia/Shanghai', offsetHours: 8, endExclusive: true,
      startTimestamp: Date.parse('1990-05-15T05:00:00+08:00'), endTimestamp: Date.parse('1990-05-15T07:00:00+08:00'),
    }) } };
    const corrupt = { id: 'corrupt', reverseSource: { intervalStart: source.intervalStart } };
    const corruptLegacy = { id: 'bad-legacy', input: { birthReverseSource: '{broken' } };
    const compatibility = { id: 'bad-pair', person1: legacy, person2: corrupt };
    const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
      [PERSONAL_CASES_STORAGE_KEY]: JSON.stringify([legacy, legacyWithZone, corrupt, corruptLegacy]),
      [COMPATIBILITY_RECORDS_STORAGE_KEY]: JSON.stringify([compatibility]),
    })), storage);
    assert.equal(summary.personalCasesAdded, 2);
    assert.equal(summary.compatibilityAdded, 0);
    assert.deepEqual(summary.invalidCaseRecords?.map(({ id }) => id), ['corrupt', 'bad-legacy', 'bad-pair']);
    assert.deepEqual(decodePersonalCase(legacy)?.reverseSource, source);
    assert.equal(decodePersonalCase(legacyWithZone)?.reverseSource?.timezone, 8);
    assert.equal(decodePersonalCase(corrupt)?.reverseSource, null);
    const loader = registerHooks({
      load(url, context, next) {
        return url.endsWith('.css')
          ? { format: 'module', source: '', shortCircuit: true }
          : next(url, context);
      },
    });
    try {
      const { BaziReversePanel } = await import('../../src/app/components/person/BaziReversePanel');
      assert.match(renderToStaticMarkup(createElement(BaziReversePanel, {
        source: corrupt.reverseSource as typeof source, onSelect() {},
      })), /年柱/);
    } finally {
      loader.deregister();
    }
  });

  test('新建同名同日、闰月和双胞胎保存独立档案，编辑只替换指定 ID', (t) => {
    setGlobal(t, 'localStorage', memoryStorage());
    const input = { name: '同名', calendar: 'lunar' as const, year: '2020', month: '4', day: '3', birthHour: '12' };
    const first = upsertPersonalCase(input);
    const second = upsertPersonalCase({ ...input, id: first.id, isLeapMonth: true });
    const third = upsertPersonalCase({ ...input, birthHour: '13' });
    assert.equal(new Set([first.id, second.id, third.id]).size, 3);
    assert.equal(upsertPersonalCase({ ...input, birthHour: '13' }, first.id).id, first.id);
    assert.equal(loadPersonalCases().length, 3);
    assert.equal(loadPersonalCases().find(({ id }) => id === second.id)?.isLeapMonth, true);
  });

  test("完整档案替换时保留显式时差并清空上一人的地点", async () => {
    await ensureCaseLocationResolverLoaded();
    const fixed = createDefaultPersonalCase({ id: 'fixed', birthPlace: '北京市 东城区', timezone: 8 });
    assert.equal(fixed.timeZoneId, undefined);
    assert.equal(fixed.timezone, 8);
    const empty = createDefaultPersonalCase({ id: 'empty', birthPlace: '' });
    assert.equal(empty.latitude, undefined);
    assert.equal(empty.longitude, undefined);
    assert.equal(empty.timeZoneId, undefined);
  });

  test('运势报告按键与更新时间合并，空对象和较旧备份不写入', async () => {
    const storage = memoryStorage();
    const key = 'mingyu.v2.fortune.reports';
    const report = (updatedAt: number) => ({ updatedAt, status: '完成', messages: [{ role: 'assistant', content: String(updatedAt) }] });
    storage.setItem(key, JSON.stringify({ local: report(1), shared: report(3), unchanged: report(5) }));
    const restore = (reports: Record<string, unknown>) => importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
      [key]: JSON.stringify(reports),
    })), storage);
    const original = storage.getItem(key);
    assert.equal((await restore({})).settingsRestored, 0);
    assert.equal(storage.getItem(key), original);
    assert.equal((await restore({ shared: report(2) })).settingsRestored, 0);
    assert.equal(storage.getItem(key), original);
    assert.equal((await restore({ incoming: report(2), shared: report(4), unchanged: report(1) })).settingsRestored, 1);
    assert.deepEqual(JSON.parse(storage.getItem(key)!), {
      local: report(1), shared: report(4), unchanged: report(5), incoming: report(2),
    });
  });

  test('乌鲁木齐真太阳时候选用原半开范围重排，时柱与卡片一致', async () => {
    const result = await computeTimeReverseCandidates({
      targetCaseId: null, targetCaseUpdatedAt: null,
      name: '', gender: 'male', calendar: 'solar', isLeapMonth: false,
      year: '1990', month: '5', day: '15', birthPlace: '乌鲁木齐', longitude: 87.6177, latitude: 43.7928,
      timezone: 8, fuzzyTimeSlot: '', fuzzyHourFrom: '', fuzzyHourTo: '', birthMemory: '',
    });
    const candidate = result?.candidates.find((item) => item.timeWindow.startsWith('07:') && item.hourPillar === '己卯');
    assert.ok(candidate, JSON.stringify(result?.candidates.map(({ timeWindow, hourPillar }) => ({ timeWindow, hourPillar }))));
    assert.equal(candidate.shichenLabel, '卯时');
    assert.equal(candidate.birthRange.timeStandard, 'true-solar');
    assert.equal(candidate.birthRange.endExclusive, true);
    const person = createDefaultPersonalCase({ id: 'candidate', birthPlace: '乌鲁木齐', longitude: 87.6177,
      ...buildTimeReverseCandidatePatch(candidate) });
    const restored = decodePersonalCase(JSON.parse(JSON.stringify(person)))!;
    const payload = buildPersonalResultPayload(restored, 'bazi', '核对候选时柱');
    assert.equal(payload.birth, undefined);
    const chart = await calculate('bazi', payload);
    assert.ok(chart.data.unknown?.segments.length);
    assert.deepEqual(new Set(chart.data.unknown.segments.map((seg) => seg.pillars.hour.ganZhi)), new Set([candidate.hourPillar]));
    const representative = await calculate('bazi', buildPersonalResultPayload({
      ...restored, timeReverseBirthRange: undefined,
    }, 'bazi', '核对估算时刻'));
    assert.equal(representative.data.chart?.pillars.hour.ganZhi, candidate.hourPillar);
  });

  test('历史刷新核验 IndexedDB 更新版本，删除后清除关联会话快照并回退', async (t) => {
    const storage = memoryStorage();
    const sessionStorage = memoryStorage();
    setGlobal(t, 'localStorage', storage);
    const historyState = { state: { mingyuResultEntryId: 'entry' } };
    const window = Object.assign(new EventTarget(), { sessionStorage, history: historyState });
    setGlobal(t, 'window', window);
    const id = 'record';
    const base = { id, type: 'divination', method: 'tarot', methodLabel: '塔罗', question: '归档',
      inputJson: '{}', createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-02-01T00:00:00Z' };
    let records = [base];
    let currentResult = { data: { card: 'current' } };
    function request<T>(result: T) {
      const req = { result, onsuccess() {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    }
    setGlobal(t, 'indexedDB', {
      open: () => request({
        close() {},
        transaction: () => ({
          objectStore: (store: string) => store === HISTORY_META_STORE
            ? { getAll: () => request(records.slice()) }
            : { get: () => request({ result: currentResult }) },
        }),
      }),
    });
    const parsed = parseWorkspaceLocation('/result/tarot', '?mode=divination&record=record', {
      defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao',
    });
    const save = (entryId: string, recordUpdatedAt: string) => saveResultSnapshot({
      url: parsed.canonicalPath, mode: 'divination', activeMethod: 'tarot', featureId: 'tarot', domainHint: 'divination',
      recordId: id, recordUpdatedAt, entryId, initialResult: { data: { card: 'stale' } },
    });
    save('entry', '2025-01-01T00:00:00Z');
    save('other-entry', base.updatedAt);
    const opened: unknown[] = [];
    const deps: Parameters<typeof restoreResultFromLocationAction>[0] = {
      activeResultMetaRef: { current: { mode: 'divination', domainHint: 'divination', featureId: 'tarot' } },
      setCompatibilityMethod() {}, setPreferredPersonalChartTab() {},
      isCurrent: () => true,
      async openResult(ctx, commit) { commit(); opened.push(ctx.initialResult); },
      navigateToRoute() { opened.push('fallback'); },
    };
    await restoreResultFromLocationAction(deps, parsed);
    assert.deepEqual(opened, [currentResult]);
    assert.equal(loadResultSnapshot('entry'), null);

    save('entry', base.updatedAt);
    await restoreResultFromLocationAction(deps, parsed);
    assert.deepEqual(opened.at(-1), { data: { card: 'stale' } });

    currentResult = { data: { card: 'edited' } };
    records = [{ ...base, updatedAt: '2025-03-01T00:00:00Z' }];
    await restoreResultFromLocationAction(deps, parsed);
    assert.deepEqual(opened.at(-1), currentResult);

    save('entry', records[0].updatedAt);
    save('other-entry', records[0].updatedAt);
    // Install the store's real storage-event listener after setting the browser globals.
    setGlobal(t, 'BroadcastChannel', undefined);
    const listenerStore = await import('../../src/web/workspace/cases-store.ts?w2b-history-sync');
    records = [];
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'mingyu:history-sync', newValue: '1:deleted' }));
    await listenerStore.ensureDivinationHistoryReady();
    assert.equal(loadResultSnapshot('entry'), null);
    assert.equal(loadResultSnapshot('other-entry'), null);
    await restoreResultFromLocationAction(deps, parsed);
    assert.deepEqual(opened.at(-1), 'fallback');
  });

  test('范围扫描拒绝非法农历种子并冻结扫描规则', async (t) => {
    const invalid = { calendar: 'lunar' as const, year: '2020', month: '1', day: '1', isLeapMonth: true };
    assert.equal(validatePersonalCase(invalid).ok, false);
    assert.equal(buildInitialRangeSeed(invalid).birthDate, '');
    assert.match(buildInitialRangeSeed(invalid).dateError ?? '', /农历/);
    const rules = structuredClone(DEFAULT_GLOBAL_RULES);
    rules.astro.houseSystem = 'equal';
    rules.qizheng.mingGongMethod = 'ascendant';
    const request = {
      question: '核对范围规则',
      birth: { year: 2024, month: 3, day: 20, hour: 11, minute: 6, second: 20, timezone: 8, longitude: 116.4, latitude: 39.9 },
      range: { start: '2024-03-20T11:06:20+08:00', end: '2024-03-20T11:06:22+08:00' },
    };
    const astrolabe = prepareRangeScanPayload('astrolabe-range', request, rules);
    const qizheng = prepareRangeScanPayload('qizheng-range', {}, rules);
    rules.astro.houseSystem = 'whole_sign';
    rules.qizheng.mingGongMethod = 'mao-palace';
    assert.deepEqual(astrolabe.options, { houseSystem: 'equal' });
    assert.deepEqual(qizheng.options, { mingGongMethod: 'ascendant' });
    const result = await runRangeScanInBackground('astrolabe-range', astrolabe) as {
      data: { branches: Array<{ first: { basis: { houseSystem: string } } }> };
    };
    assert.equal(result.data.branches[0]?.first.basis.houseSystem, 'equal');

    setGlobal(t, 'window', {
      sessionStorage: memoryStorage(), history: { state: { mingyuResultEntryId: 'range' } },
    });
    const parsed = parseWorkspaceLocation('/result/astrolabe-range', '?mode=divination', {
      defaultChartFeature: 'bazi', defaultDivinationFeature: 'liuyao',
    });
    saveResultSnapshot({
      url: parsed.canonicalPath, mode: 'divination', activeMethod: 'astrolabe-range',
      domainHint: 'personal-chart', featureId: 'range', entryId: 'range', initialPayload: astrolabe,
    });
    let restoredPayload: unknown;
    await restoreResultFromLocationAction({
      activeResultMetaRef: { current: { mode: 'divination', featureId: 'range', domainHint: 'personal-chart' } },
      setCompatibilityMethod() {}, setPreferredPersonalChartTab() {}, isCurrent: () => true,
      async openResult(ctx, commit) { commit(); restoredPayload = ctx.initialPayload; },
      navigateToRoute() { assert.fail('有冻结参数的范围结果可重算'); },
    }, parsed);
    assert.deepEqual(restoredPayload, astrolabe);
  });

  test('范围 Worker 区分 API 缺失、加载失败、计算异常和 messageerror，失败后可重试', async (t) => {
    setGlobal(t, 'window', {});
    setGlobal(t, '__MINGYU_BROWSER_ASSETS__', true);
    setGlobal(t, 'Worker', undefined);
    await assert.rejects(runRangeScanInBackground('astrolabe-range', {}), { code: 'WORKER_UNAVAILABLE' });
    let worker: FakeWorker;
    class FakeWorker {
      request?: { id: number };
      onerror?: (event: { message: string; error?: Error }) => void;
      onmessageerror?: (event: Event) => void;
      onmessage?: (event: { data: unknown }) => void;
      terminated = false;
      constructor() { worker = this; }
      postMessage(req: { id: number }) { this.request = req; }
      terminate() { this.terminated = true; }
      send(type: string, fields: object) { this.onmessage?.({ data: { id: this.request?.id, type, ...fields } }); }
    }
    setGlobal(t, 'Worker', FakeWorker);
    const start = () => runRangeScanInBackground('astrolabe-range', {});
    const load = start();
    const loadError = new Error('Failed to load module script');
    worker!.onerror?.({ message: loadError.message, error: loadError });
    await assert.rejects(load, { code: 'WORKER_LOAD_FAILED', cause: loadError });
    assert.equal(worker!.terminated, true);
    const message = start();
    const event = new Event('messageerror');
    worker!.onmessageerror?.(event);
    await assert.rejects(message, { code: 'MESSAGE_ERROR', cause: event });
    assert.equal(worker!.terminated, true);
    const failure = start();
    worker!.send('error', { error: '出生时区偏移无效' });
    await assert.rejects(failure, { code: 'CALCULATION_FAILED', cause: '出生时区偏移无效' });
    const retry = start();
    worker!.send('result', { result: 'ok' });
    assert.equal(await retry, 'ok');
  });

  test('Markdown 每条回复注明请求模型，来源不明的旧回复省略标注', () => {
    const result = buildMarkdownExport([
      { role: 'assistant', content: '旧解读' },
      { role: 'user', content: '继续' },
      { role: 'assistant', content: '第一条追问回复', model: 'model-A' },
      { role: 'user', content: '再继续' },
      { role: 'assistant', content: '第二条追问回复', model: 'model-B' },
    ]);
    assert.match(result, /核心盘面解读\n\n旧解读/);
    assert.match(result, /追问回复 1\n\n- 解读模型：model-A\n\n第一条追问回复/);
    assert.match(result, /追问回复 2\n\n- 解读模型：model-B\n\n第二条追问回复/);
  });

  test('运势预览和提示词同键共用运行中的计算，后续调用复用结果', async () => {
    const query = { scope: 'daily' as const, year: 2026, month: 12, day: 2, selectedCase: null };
    const data = loadFortuneDataOnly(query);
    const prompt = ensureFortunePrompt(query);
    assert.equal(data, prompt);
    const result = await prompt;
    assert.ok(result.promptText.length > 20);
    assert.equal(await ensureFortunePrompt(query), result);
  });

  test('浏览器汉字分片按 LRU 淘汰，复用并发分片且可重试失败请求', async (t) => {
    const seen: string[] = [];
    let fail = true;
    setGlobal(t, 'fetch', async (url: string) => {
      seen.push(url);
      if (url.endsWith('references-80.json') && fail) {
        fail = false;
        return new Response('failed', { status: 503 });
      }
      return new Response('{"1":"字"}', { headers: { 'content-type': 'application/json' } });
    });
    const get = (n: number) => browserCharacterShard('definitions', n);
    await Promise.all([get(0), get(0)]);
    assert.equal(seen.length, 1);
    for (let i = 1; i < BROWSER_CHARACTER_SHARD_LIMIT; i++) await get(i);
    await get(0);
    await get(BROWSER_CHARACTER_SHARD_LIMIT);
    await get(0);
    assert.equal(seen.filter((url) => url.endsWith('definitions-00.json')).length, 1);
    await get(1);
    assert.equal(seen.filter((url) => url.endsWith('definitions-01.json')).length, 2);
    await assert.rejects(browserCharacterShard('references', 80));
    assert.deepEqual(await browserCharacterShard('references', 80), { 1: '字' });
  });
});
