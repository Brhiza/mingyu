import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { test, type TestContext, describe } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DIVINATION_RECORDS_STORAGE_KEY,
  PERSONAL_CASES_STORAGE_KEY,
  decodeCompatibilityRecord,
  decodePersonalCase,
  mergeArrayById,
} from '../../src/web/workspace/case-codec';
import {
  decodeDivinationHistory,
  decodeDivinationRecord,
  encodeDivinationRecord,
  matchesHistoryIdentity,
  type DivinationRecord,
} from '../../src/web/workspace/divination-codec';
import { BACKUP_FORMAT_TAG, BACKUP_SCHEMA_VERSION, encodeBackupPayload, parseAndValidateBackupPayload } from '../../src/web/workspace/workspace-migrations';
import {
  createHistoryWriteQueue,
  migrateLegacyLocalHistoryToDb,
  readLocalValue,
  updateHistoryBatchInDb,
  writeLocalJson,
} from '../../src/web/workspace/history-tx';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import {
  importDivinationRecords,
  loadDivinationRecordResult,
  loadPersonalCases,
  saveDivinationRecord,
  savePersonalCase,
  createDefaultPersonalCase,
  loadCompatibilityRecords,
  upsertCompatibilityRecord,
} from '../../src/web/workspace/cases-store';
import { checkResultPageClosure, resolveDynamicManifestEntry } from '../../scripts/check-worker-profile.mjs';
import { restoreResultFromLocationAction } from '../../src/app/workspace-result-restore';
import { createAsyncGeneration } from '../../src/lib/async-generation';
import { fetchOfflineManifest, checkForPwaUpdate, downloadOfflinePack, type PwaOfflineManifest } from '../../src/lib/pwa';
import { getSkinCardBackUrl, getSkinOracleCardUrl, loadAssetManifest, setCustomAssetOriginOverride } from '../../src/web/remote-assets';
import { normalizeCivilClock, normalizeCoordinate, normalizeTimeZone, normalizeYear } from '../../src/core/date-coord-normalize';
import { OFFLINE_CARD_BACKS, isOfflineShellAssetList } from '../../src/lib/offline-manifest-rules';
import { hasReportContent, loadReportDigest } from '../../src/web/web-report';
import { readSavedFortuneReports } from '../../src/web/workspace/fortune-storage';
import { importLocalDataBackupAsync } from '../../src/web/workspace/data-backup';
import { AGENT_SESSIONS_STORAGE_KEY, createEmptyAgentSession, loadAgentSessions, commitAgentSessions } from '../../src/web/web-agent-storage';
import { normalizeNumberEnergyInput, validateNumberEnergyInput } from '../../src/core/number-energy-input';
import { loadStoredSingleReadings, SINGLE_READINGS_STORAGE_KEY } from '../../src/web/workspace/single-reading-storage';
import { setWebAiMode, writeWebAiConfig } from '../../src/web/web-ai';
import { ONLINE_REPORT_FORMAT_RULE } from '../../src/app/components/shared/useStreamingChartReading';
import { mountSingleReading } from './reading-panel-harness';
import { type RunAgentTurnCallbacks } from '../../src/web/web-agent';

describe("workspace codecs and transactions", () => {
  function memoryStorage(capacity = Infinity) {
    const values = new Map<string, string>();
    return {
      get length() { return values.size; },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      setItem(key: string, value: string) {
        if (value.length > capacity) throw new DOMException('Quota exceeded', 'QuotaExceededError');
        values.set(key, value);
      },
      removeItem: (key: string) => { values.delete(key); },
      clear: () => values.clear(),
    } satisfies Storage;
  }

  test('档案、合盘与原盘走同一编解码入口，兼容旧档案及旧备份版本', () => {
    const legacy = {
      id: ' c1 ', name: '甲', gender: 'female', input: {
        dateType: 'lunar', year: 1990, month: ' 2 ', day: 3, timeIndex: '-1',
        birthLongitude: '0', birthLatitude: '0',
      },
      lifeEvents: [{ year: 2010, summary: ' 毕业 ' }, { year: 1400, summary: '无效' }],
    };
    const person = decodePersonalCase(legacy)!;
    assert.equal(person.id, 'c1');
    assert.equal(person.calendar, 'lunar');
    assert.equal(person.month, '2');
    assert.equal(person.timeIndex, 'unknown');
    assert.equal(person.longitude, 0);
    assert.equal(person.latitude, 0);
    assert.deepEqual(person.lifeEvents, [{ year: 2010, summary: '毕业' }]);
    assert.deepEqual(decodePersonalCase(JSON.parse(JSON.stringify(person))), person);
    assert.equal(decodeCompatibilityRecord(null), null);
    assert.equal(decodeCompatibilityRecord({
      id: 'pair', person1: person, person2: { ...person, id: 'c2' }, inputJson: '{"relationship":"career"}',
    })?.relationship, 'career');

    const original = { summary: { title: ' 原盘 ' }, data: { board: 1 } };
    const row = decodeDivinationRecord({
      id: 'history', method: 'tarot', updatedAt: '2026-01-01', createdAt: '2026-01-01',
      question: ' 问题 ', fullResult: original, inputJson: '{"cards":{"b":2,"a":1}}',
    })!;
    assert.equal(row.meta.summaryTitle, '原盘');
    assert.equal(row.meta.question, '问题');
    const serialized = JSON.stringify([encodeDivinationRecord(row.meta, row.fullResult)]);
    assert.deepEqual(decodeDivinationHistory(serialized), [row]);
    assert.ok(matchesHistoryIdentity(row.meta, { ...row.meta, inputJson: '{"cards":{"a":1,"b":2}}' }));
    assert.ok(!matchesHistoryIdentity(row.meta, { ...row.meta, caseId: 'another' }));

    const items = { [DIVINATION_RECORDS_STORAGE_KEY]: serialized };
    const payload = encodeBackupPayload(items);
    assert.equal(payload.schemaVersion, BACKUP_SCHEMA_VERSION);
    assert.deepEqual(parseAndValidateBackupPayload(JSON.stringify(payload)), { items });
    for (const version of [undefined, 0]) {
      assert.deepEqual(parseAndValidateBackupPayload(JSON.stringify({ format: BACKUP_FORMAT_TAG, schemaVersion: version, items })), { items });
    }
    assert.throws(() => parseAndValidateBackupPayload(JSON.stringify({ ...payload, schemaVersion: 999 })), /备份版本/);
    assert.deepEqual(mergeArrayById([person], [{ ...person, name: '副本' }, { id: 'new' }, null, { id: 'overflow' }], 2), {
      merged: [person, { id: 'new' }], added: 1, invalid: true,
    });
  });

  test('受限存储写失败保留旧快照，旧本地历史迁移及写入队列严格串行化', async (t) => {
    const storage = memoryStorage(150);
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
    t.after(() => Reflect.deleteProperty(globalThis, 'localStorage'));
    const rows = [
      { id: 'metadata', text: 'x'.repeat(200) },
      { id: 'original', fullResult: { data: { cards: ['one'] } } },
    ];
    assert.ok(writeLocalJson('mirror', [rows[1]], storage));
    assert.deepEqual(JSON.parse(readLocalValue('mirror', storage)!), [rows[1]]);
    assert.equal(writeLocalJson('mirror', rows, storage), false);
    assert.deepEqual(JSON.parse(storage.getItem('mirror')!), [rows[1]]);

    const failed = await importDivinationRecords([{ id: 'too-large', method: 'tarot', result: rows[1]!.fullResult }], storage);
    assert.deepEqual(failed, { added: 0, conflicts: 0, failed: true });
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
    assert.equal(await updateHistoryBatchInDb(() => { throw new Error('missing IDB'); }), null);
    assert.equal(await migrateLegacyLocalHistoryToDb(storage), true);

    const roomy = memoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { value: roomy, configurable: true });
    const original = { data: { cards: ['old'] } };
    const [imported, saved] = await Promise.all([
      importDivinationRecords([{ id: 'round-trip', method: 'tarot', question: '旧问题', inputJson: '{"cards":[1]}', result: original }]),
      saveDivinationRecord({ id: 'new', method: 'tarot', question: '新问题', inputJson: '{"cards":[2]}', result: { data: { cards: ['new'] } } }),
    ]);
    assert.equal(imported.added, 1);
    assert.equal(saved?.id, 'new');
    assert.deepEqual(await loadDivinationRecordResult('round-trip'), original);
    const enqueue = createHistoryWriteQueue();
    const order: number[] = [];
    const rejection = enqueue(async () => { order.push(1); throw new Error('aborted'); });
    const next = enqueue(async () => { order.push(2); return 'committed'; });
    await assert.rejects(rejection, /aborted/);
    assert.equal(await next, 'committed');
    assert.deepEqual(order, [1, 2]);
  });

  test('IndexedDB 元数据和原盘由同一笔事务提交，中止时调用方收不到成功结果', async (t) => {
    const staged: Array<{ store: string; row: unknown }> = [];
    const finishedWriting = Promise.withResolvers<void>();
    const transaction = {
      oncomplete() {},
      onabort() {},
      abort() { this.onabort(); },
      objectStore(store: string) {
        return {
          getAll() {
            const request = { result: [], onsuccess() {} };
            queueMicrotask(() => {
              request.onsuccess();
              finishedWriting.resolve();
            });
            return request;
          },
          put(row: unknown) { staged.push({ store, row }); },
        };
      },
    };
    const database = {
      transaction(stores: string[], mode: string) {
        assert.deepEqual(stores, [HISTORY_META_STORE, HISTORY_RESULT_STORE]);
        assert.equal(mode, 'readwrite');
        return transaction;
      },
    };
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        open() {
          const request = { result: database, onsuccess() {} };
          queueMicrotask(() => request.onsuccess());
          return request;
        },
      },
    });
    t.after(() => Reflect.deleteProperty(globalThis, 'indexedDB'));
    const meta = { id: 'chart', updatedAt: '2026-01-01' };
    const result = { data: { card: 1 } };
    const plan = () => ({ entries: [{ meta, result }], deleteIds: [], result: 'committed' });
    let settled = false;
    const first = updateHistoryBatchInDb(plan).finally(() => { settled = true; });
    await finishedWriting.promise;
    assert.equal(settled, false);
    assert.deepEqual(staged, [
      { store: HISTORY_META_STORE, row: meta },
      { store: HISTORY_RESULT_STORE, row: { ...meta, result } },
    ]);
    transaction.onabort();
    assert.equal(await first, null);

    staged.length = 0;
    const retry = updateHistoryBatchInDb(plan);
    await new Promise<void>((resolve) => setImmediate(resolve));
    transaction.oncomplete();
    assert.equal(await retry, 'committed');
    assert.equal(staged.length, 2);
  });

  class MinimalElement extends EventTarget {
    className = '';
    textContent = '';
    hidden = false;
    children: MinimalElement[] = [];
    parentElement?: MinimalElement;
    readonly attributes = new Map<string, string>();
    readonly classList = {
      add: (name: string) => this.classList.toggle(name, true),
      remove: (name: string) => this.classList.toggle(name, false),
      contains: (name: string) => this.className.split(/\s+/).includes(name),
      toggle: (name: string, present: boolean) => {
        const names = new Set(this.className.split(/\s+/).filter(Boolean));
        if (present) names.add(name);
        else names.delete(name);
        this.className = [...names].join(' ');
      },
    };

    constructor(readonly tag: string) { super(); }

    get childElementCount() { return this.children.length; }
    get firstElementChild() { return this.children[0] ?? null; }
    get firstChild() { return this.firstElementChild; }
    get childNodes() { return this.children; }
    setAttribute(key: string, value: string) { this.attributes.set(key, value); }
    getAttribute(key: string) { return this.attributes.get(key) ?? null; }
    removeAttribute(key: string) { this.attributes.delete(key); }
    prepend(child: MinimalElement) {
      child.remove();
      child.parentElement = this;
      this.children.unshift(child);
    }
    append(...children: MinimalElement[]) { for (const node of children) this.appendChild(node); }
    appendChild(child: MinimalElement) {
      child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    remove() {
      if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((node) => node !== this);
      this.parentElement = undefined;
    }
    replaceChildren(...children: MinimalElement[]) {
      for (const child of this.children) child.parentElement = undefined;
      this.children = [];
      this.append(...children);
    }
    contains(child: MinimalElement): boolean { return this === child || this.children.some((node) => node.contains(child)); }
    closest() { return null; }
    querySelectorAll(selector: string): MinimalElement[] {
      const matches = (node: MinimalElement) => selector.startsWith('.') ? node.classList.contains(selector.slice(1)) : node.tag === selector;
      return this.children.flatMap((node) => [...(matches(node) ? [node] : []), ...node.querySelectorAll(selector)]);
    }
    querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  }

  test('工作台 Hooks 可经首页正常入口组装', async (t) => {
    const styles = registerHooks({
      load(url, context, nextLoad) {
        return new URL(url).pathname.endsWith('.css')
          ? { format: 'module', source: '', shortCircuit: true }
          : nextLoad(url, context);
      },
    });
    t.after(() => styles.deregister());
    const { WorkspaceApp } = await import('../../src/app/WorkspaceApp');
    Object.defineProperty(globalThis, 'document', {
      value: { documentElement: new MinimalElement('html') },
      configurable: true,
    });
    t.after(() => Reflect.deleteProperty(globalThis, 'document'));
    const { WorkspaceModalProvider } = await import('../../src/app/contexts/WorkspaceModalContext');
    const html = renderToStaticMarkup(createElement(WorkspaceModalProvider, null, createElement(WorkspaceApp)));
    assert.match(html, /workspace-main is-home/);
    assert.match(html, /<nav[^>]+aria-label="移动端底部主导航"/);
  });

  test('旧独立案盘迁移成功后只写规范字段，失败或无法解码时保留原始键', (t) => {
    const legacyKey = 'mingyu.v2.personalCase:legacy';
    const brokenKey = 'mingyu.v2.personalCase:broken';
    const legacy = JSON.stringify({ id: 'legacy', input: { dateType: 'lunar', year: 1990, month: 2, day: 3, birthLongitude: '0' } });
    const broken = '{"id":"broken","input":{"year":"?"}}';
    const storage = memoryStorage();
    storage.setItem(legacyKey, legacy);
    storage.setItem(brokenKey, broken);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, 'window', previous);
      else Reflect.deleteProperty(globalThis, 'window');
    });
    const write = storage.setItem;
    const failure = t.mock.method(storage, 'setItem', (key: string, value: string) => {
      if (key === PERSONAL_CASES_STORAGE_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      write(key, value);
    });
    assert.equal(loadPersonalCases().at(0)?.longitude, 0);
    assert.equal(storage.getItem(legacyKey), legacy);
    assert.equal(storage.getItem(brokenKey), broken);

    failure.mock.restore();
    assert.equal(loadPersonalCases().at(0)?.id, 'legacy');
    assert.equal(storage.getItem(legacyKey), null);
    assert.equal(storage.getItem(brokenKey), broken);
    const [stored] = JSON.parse(storage.getItem(PERSONAL_CASES_STORAGE_KEY)!);
    assert.equal(stored.caseVersion, 2);
    assert.equal(stored.calendar, 'lunar');
    assert.equal(stored.longitude, 0);
    assert.equal(Object.hasOwn(stored, 'input'), false);
    assert.equal(Object.hasOwn(stored, 'birthLongitude'), false);
    assert.equal(savePersonalCase({ name: '新档案' }).name, '新档案');
    assert.equal(storage.getItem(brokenKey), broken);

    const brokenList = '{"not":"an array"}';
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, brokenList);
    storage.setItem(legacyKey, legacy);
    assert.equal(loadPersonalCases().at(0)?.id, 'legacy');
    assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), brokenList);
    assert.equal(storage.getItem(legacyKey), legacy);
  });

  describe('workspace async and restore', () => {
    function setGlobal(t: TestContext, key: string, value: unknown) {
      const previous = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { value, configurable: true });
      t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key));
    }

    function memoryStorage(): Storage {
      const values = new Map<string, string>();
      return {
        get length() { return values.size; },
        clear: () => values.clear(),
        key: (index) => [...values.keys()][index] ?? null,
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => { values.set(key, value); },
        removeItem: (key) => { values.delete(key); },
      };
    }

    function ignoreComponentCss(t: TestContext) {
      const hook = registerHooks({
        load(url, context, nextLoad) {
          return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
        },
      });
      t.after(() => hook.deregister());
    }

    function deferred() {
      let resolve!: () => void;
      const promise = new Promise<void>((done) => { resolve = done; });
      return { promise, resolve };
    }

    test('异步代次遇到连续提交、旧清理和外部取消时只接纳当前结果', async () => {
      const generation = createAsyncGeneration();
      const slow = deferred();
      const controller = new AbortController();
      const a = generation.begin(controller);
      const commits: string[] = [];
      const stale = slow.promise.then(() => { if (generation.isCurrent(a)) commits.push('旧结果'); });
      const b = generation.begin();
      assert.equal(controller.signal.aborted, true);
      generation.invalidate(a);
      assert.equal(generation.isCurrent(b), true);
      commits.push('新结果');
      slow.resolve();
      await stale;
      assert.deepEqual(commits, ['新结果']);

      const external = new AbortController();
      const c = generation.begin(external);
      external.abort();
      assert.equal(generation.isCurrent(c), false);
      generation.invalidate();
      assert.equal(generation.isCurrent(b), false);
    });

    test('公历范围分域校验，零度坐标和 UTC 零偏移有效', () => {
      for (const [domain, min, max] of [['residential', 1864, 2100], ['birth', 1900, 2100], ['solar-term', 1900, 2199]] as const) {
        assert.equal(normalizeYear(String(min), domain), min);
        assert.equal(normalizeYear(max, domain), max);
        assert.equal(normalizeYear(min - 1, domain), undefined);
        assert.equal(normalizeYear(max + 1, domain), undefined);
        assert.equal(normalizeYear(`${min}年`, domain), undefined);
      }
      assert.equal(normalizeCoordinate('0', 'latitude'), 0);
      assert.equal(normalizeCoordinate(0, 'longitude'), 0);
      assert.equal(normalizeCoordinate(' ', 'latitude'), undefined);
      assert.equal(normalizeCoordinate(91, 'latitude'), undefined);
      assert.equal(normalizeCoordinate(Infinity, 'longitude'), undefined);
      assert.deepEqual(normalizeTimeZone({ timezone: 0 }), { timezone: 0 });
      assert.deepEqual(normalizeTimeZone({ timeZoneId: 'America/New_York', timezone: 8 }), { timeZoneId: 'America/New_York' });
      assert.equal(normalizeCivilClock('2023-02-29', '09:20'), undefined);
      assert.equal(normalizeCivilClock('2024-02-29', '24:00'), undefined);
      assert.deepEqual(normalizeCivilClock('2024-02-29', '09:20'), { year: 2024, month: 2, day: 29, hour: 9, minute: 20, second: 0 });
    });

    test('历法面板拒绝 1899，并将观测地的时间制交给实际历法引擎', async (t) => {
      ignoreComponentCss(t);
      const { buildAstroCalendarPayload } = await import('../../src/app/components/culture/AstroCalendarPanel');
      const { calendarTool } = await import('../../src/systems/calendar-tool');
      const ny = { displayName: '纽约', latitude: 40.71, longitude: -74.01, timeZoneId: 'America/New_York' };
      assert.equal(buildAstroCalendarPayload('solar-term', '2026-07-01', '1899', '12:00', ny), undefined);
      for (const kind of ['true-solar', 'solar-illumination'] as const) {
        for (const [date, offset] of [['2026-01-01', -5], ['2026-07-01', -4]] as const) {
          const payload = buildAstroCalendarPayload(kind, date, '', '12:00', ny);
          assert.ok(payload);
          const { data } = await calendarTool(payload as Parameters<typeof calendarTool>[0]);
          assert.ok('timezone' in data.result);
          assert.equal(data.result.timezone, offset);
        }
      }
      const zero = { displayName: '本初子午线', latitude: 0, longitude: 0, timezone: 0 };
      const payload = buildAstroCalendarPayload('solar-illumination', '2026-01-01', '', '12:00', zero);
      assert.deepEqual(payload?.calendar, {
        kind: 'solar-illumination', longitude: 0, latitude: 0,
        time: { year: 2026, month: 1, day: 1, hour: 12, minute: 0, second: 0, timezone: 0 },
      });
    });

    test('备份补盘比较结构化核心输入和身份字段，保留本地记录', async () => {
      const storage = memoryStorage();
      const key = 'mingyu.v2.history.records';
      const original = { data: { cards: [1, 2, 3] } };
      const row = { id: 'one', method: 'tarot', question: '问题', caseId: 'A', inputJson: '{"options":{"count":3,"cards":[1,2,3]},"spread":"three"}' };
      storage.setItem(key, JSON.stringify([row]));
      for (const different of [
        { question: '另一个问题' }, { method: 'liuyao' }, { caseId: 'B' },
        { inputJson: '{"options":{"count":3,"cards":[3,2,1]},"spread":"three"}' }, { inputJson: '{}' },
      ]) {
        assert.deepEqual(await importDivinationRecords([{ ...row, ...different, result: original }], storage), {
          added: 0, conflicts: 1, failed: false,
        });
        assert.deepEqual(JSON.parse(storage.getItem(key)!), [row]);
      }
      assert.deepEqual(await importDivinationRecords([{
        ...row, question: ' 问题 ', inputJson: '{"spread":"three","options":{"cards":[1,2,3],"count":3}}', result: original,
      }], storage), { added: 1, conflicts: 0, failed: false });
      assert.deepEqual(JSON.parse(storage.getItem(key)!)[0].result, original);
    });

    test('合盘按双方地点及时制查重，匹配旧记录时继续使用它的 ID', (t) => {
      const storage = memoryStorage();
      setGlobal(t, 'localStorage', storage);
      const first = createDefaultPersonalCase({ name: '甲', longitude: 0, latitude: 0, timezone: 0 });
      const second = createDefaultPersonalCase({ name: '乙', longitude: 116.4, latitude: 39.9, timezone: 8 });
      const baseline = upsertCompatibilityRecord(first, second);
      storage.setItem('mingyu.v2.compatibility.records', JSON.stringify([{ ...baseline, id: '旧合盘' }]));
      assert.equal(upsertCompatibilityRecord(first, second).id, '旧合盘');
      const variants = [
        upsertCompatibilityRecord({ ...first, longitude: 1 }, second),
        upsertCompatibilityRecord({ ...first, timezone: 1 }, second),
        upsertCompatibilityRecord(first, { ...second, latitude: 40 }),
        upsertCompatibilityRecord(first, { ...second, timeZoneId: 'Asia/Shanghai' }),
        upsertCompatibilityRecord(first, { ...second, useTrueSolarTime: true }),
      ];
      assert.equal(new Set(variants.map(({ id }) => id)).size, variants.length);
      assert.equal(loadCompatibilityRecords().length, variants.length + 1);
    });

    test('过期恢复任务与术式不一致的历史链接均不会打开原盘', async (t) => {
      const storage = memoryStorage();
      setGlobal(t, 'localStorage', storage);
      const result = { data: { cards: [1, 2, 3] } };
      storage.setItem('mingyu.v2.history.records', JSON.stringify([{
        id: 'record', method: 'tarot', question: '问题', inputJson: '{"spread":"three"}', result,
      }]));
      const visited: string[] = [];
      const generation = createAsyncGeneration();
      const makeDeps = (token: ReturnType<typeof generation.begin>) => ({
        activeResultMetaRef: { current: { mode: 'divination' as const, featureId: 'tarot', domainHint: 'divination' as const } },
        setCompatibilityMethod() {},
        setPreferredPersonalChartTab() {},
        isCurrent: () => generation.isCurrent(token),
        openResult: async (ctx: { activeMethod: string }, commit: () => void) => { commit(); visited.push(ctx.activeMethod); },
        navigateToRoute: () => { visited.push('fallback'); },
      });
      const parsed = {
        route: 'result', domainHint: 'divination', featureId: 'tarot', method: 'tarot',
        canonicalPath: '/result', resultRef: { mode: 'divination', recordId: 'record' },
      } as const;
      const stale = restoreResultFromLocationAction(makeDeps(generation.begin()), parsed);
      generation.invalidate();
      await stale;
      assert.deepEqual(visited, []);
      await restoreResultFromLocationAction(makeDeps(generation.begin()), { ...parsed, method: 'liuyao' });
      await restoreResultFromLocationAction(makeDeps(generation.begin()), parsed);
      assert.deepEqual(visited, ['fallback', 'tarot']);
    });

    test('结果页门禁定位匿名打包的动态入口，并拒绝缺失入口和传递重依赖', async () => {
      const root = '_ResultWorkbench-abc.js';
      const digest = '_situation-digest-xyz.js';
      const intermediate = '_web-report-abc.js';
      const manifest = {
        [root]: { isDynamicEntry: true, name: 'ResultWorkbench', file: 'assets/ResultWorkbench-abc.js', imports: [intermediate] },
        [intermediate]: { file: 'assets/web-report-abc.js', dynamicImports: [digest] },
        [digest]: { isDynamicEntry: true, name: 'situation-digest', file: 'assets/situation-digest-xyz.js' },
      };
      assert.equal(resolveDynamicManifestEntry(manifest, 'src/app/components/result/ResultWorkbench.tsx'), root);
      assert.doesNotThrow(() => checkResultPageClosure(manifest));
      assert.throws(() => checkResultPageClosure({ ...manifest, [intermediate]: { ...manifest[intermediate], imports: [digest] } }), /situation-digest/);
      assert.throws(() => checkResultPageClosure({ [root]: manifest[root] }), /缺少静态依赖/);
      assert.throws(() => checkResultPageClosure({ [digest]: manifest[digest] }), /唯一动态入口/);
      const report = { data: { chart: { strength: { status: '身旺' } } } };
      assert.equal(hasReportContent(report), false);
      const digestLines = await loadReportDigest(report, 'bazi', '');
      assert.ok(digestLines.some((line) => line.includes('身旺')));
      assert.equal(hasReportContent(report, { digestLines }), true);
    });

    const shellAssets = ['/assets/index-unit.js', '/assets/index-unit.css', '/assets/vendor-unit.js'];
    const coreAssets = [...shellAssets, ...OFFLINE_CARD_BACKS].map((url) => ({ url, bytes: 1 }));

    test('离线清单拒绝空核心、重复 URL、缺少入口样式或缺少任一核心资源', async () => {
      const manifest = { version: 'abcd1234', coreAssets, shellAssets, characterAssets: [] };
      const fetchManifest = (data: unknown) => fetchOfflineManifest(async () => Response.json(data));
      assert.ok(await fetchManifest(manifest));
      assert.equal(isOfflineShellAssetList([]), false);
      assert.equal(isOfflineShellAssetList(shellAssets.slice(1)), false);
      assert.equal(isOfflineShellAssetList(shellAssets.filter((url) => !url.endsWith('.css'))), false);
      for (const bad of [
        { coreAssets: [] }, { coreAssets: [...coreAssets, coreAssets[0]] },
        { shellAssets: [] }, { shellAssets: [...shellAssets, shellAssets[0]] },
        ...coreAssets.map(({ url }) => ({ coreAssets: coreAssets.filter((item) => item.url !== url) })),
      ]) {
        assert.equal(await fetchManifest({ ...manifest, ...bad }), null);
      }
    });

    test('同一神谕皮肤的远程清单刷新也会重新读取资源', async (t) => {
      ignoreComponentCss(t);
      const { subscribeOracleSkinAssets } = await import('../../src/app/components/divination/CustomOraclePanel');
      const worker = Object.assign(new EventTarget(), { controller: {} });
      const host = Object.assign(new EventTarget(), { navigator: { serviceWorker: worker } });
      setGlobal(t, 'navigator', host.navigator);
      setGlobal(t, 'window', host);
      setCustomAssetOriginOverride('https://assets.example.test');
      t.after(() => setCustomAssetOriginOverride(null));
      const ids = ['a'.repeat(20), 'b'.repeat(20)];
      const skinId = 'unit-skin';
      const paths = [
        `/divination-themes/${skinId}/cards/oracle/01.webp`,
        `/divination-themes/${skinId}/cards/tarot/back.webp`,
      ];
      const resolved: Array<Array<string | null>> = [];
      const unsubscribe = subscribeOracleSkinAssets(host as unknown as Window, () => {
        resolved.push([getSkinOracleCardUrl(skinId, 1), getSkinCardBackUrl(skinId)]);
      });
      for (const hash of ids) {
        await loadAssetManifest({
          forceRefresh: true,
          fetcher: async () => Response.json({
            version: 1,
            packages: { [`theme:${skinId}`]: { fingerprint: hash, files: paths.map((path) => ({ path, hash, bytes: 1 })) } },
          }),
        });
      }
      worker.dispatchEvent(new Event('controllerchange'));
      unsubscribe();
      host.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
      assert.deepEqual(resolved.map((urls) => urls.map((url) => decodeURIComponent(url ?? '').split('asset=').at(-1))), [
        [ids[0], ids[0]], [ids[1], ids[1]], [ids[1], ids[1]],
      ]);
    });
  });
});

describe("workspace failure recovery", () => {
  function setGlobal(t: TestContext, name: string, value: unknown) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  function installStorage(t: TestContext) {
    const values = new Map<string, string>();
    const denied = new Set<string>();
    const windowTarget = new EventTarget();
    const notices: string[] = [];
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem(key: string, value: string) {
        if (denied.has(key)) throw new DOMException('test quota', 'QuotaExceededError');
        values.set(key, value);
      },
      removeItem: (key: string) => values.delete(key),
    } as unknown as Storage;
    windowTarget.addEventListener('mingyu:toast', (event) =>
      notices.push((event as CustomEvent<{ message: string }>).detail.message));
    setGlobal(t, 'localStorage', storage);
    setGlobal(t, 'window', Object.assign(windowTarget, { localStorage: storage }));
    return { storage, windowTarget, denied, notices };
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
  }

  const realSetTimeout = globalThis.setTimeout;
  const nextTask = () => new Promise<void>((resolve) => setImmediate(resolve));
  async function waitFor(predicate: () => boolean, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    for (let attempt = 0; attempt < 20; attempt++) {
      if (predicate()) return;
      await nextTask();
    }
    while (Date.now() < deadline) {
      if (predicate()) return;
      await new Promise<void>((resolve) => realSetTimeout(resolve, 5));
    }
    assert.ok(predicate(), '未等到预期状态');
  }

  const failedChunk = 'temporary chunk failure';
  test('算盘、追问、错误提示、地点与结果样式在分片加载失败后可以重试', async (t) => {
    const modules = new Map([
      ['../calculate', 'export function calculate(_, payload) { if (!payload) throw Error("输入无效"); return "计算成功" }'],
      ['../reprompt', 'export function reprompt() { return "追问成功" }'],
      ['../core/input-error', 'export function formatInputError(error) { return "已格式化：" + error.message; }'],
      ['../../systems/location', 'export function resolveLocationCoordinates() {} export function searchLocations() {}'],
      ['../../../styles/result-workbench.css?url', 'export default "/assets/result-workbench.css";'],
      ['../../../styles/bazi-classics.css?url', 'export default "/assets/bazi-classics.css";'],
    ]);
    const attempts = new Map<string, number>();
    const hook = registerHooks({
      resolve(specifier, context, next) {
        const parent = context.parentURL ?? '';
        if (modules.has(specifier) && /\/(calc-runner|case-codec|case-location-loader|preload-result)\.ts/.test(parent)) {
          const count = (attempts.get(specifier) ?? 0) + 1;
          attempts.set(specifier, count);
          if (count === 1 && !specifier.includes('bazi-classics.css')) throw new Error(failedChunk);
          return { url: 'data:text/javascript,' + encodeURIComponent(modules.get(specifier)!), shortCircuit: true };
        }
        return next(specifier, context);
      },
      load(url, context, next) {
        return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);
      },
    });
    t.after(() => hook.deregister());
    const runner = await import('../../src/workers/calc-runner');
    await assert.rejects(runner.runCalculateInBackground('bazi', {}), { message: '计算失败，请稍后重试。' });
    await assert.rejects(runner.runCalculateInBackground('bazi', null), /已格式化：输入无效/);
    assert.equal(await runner.runCalculateInBackground('bazi', {}), '计算成功');
    await assert.rejects(runner.runRepromptInBackground({}), /已格式化：temporary chunk failure/);
    assert.equal(await runner.runRepromptInBackground({}), '追问成功');

    const { ensureCaseLocationResolverLoaded } = await import('../../src/web/workspace/case-codec');
    assert.equal(await ensureCaseLocationResolverLoaded(), null);
    assert.equal(typeof (await ensureCaseLocationResolverLoaded())?.searchLocations, 'function');

    const requests: string[] = [];
    const attached = new Set<EventTarget>();
    class MockLink extends EventTarget {
      href = '';
      remove() { attached.delete(this); }
    }
    setGlobal(t, 'document', {
      createElement: () => new MockLink(),
      querySelector: () => null,
      head: { append(link: MockLink) {
        attached.add(link);
        requests.push(link.href);
        const event = new Event(requests.length === 1 ? 'error' : 'load');
        queueMicrotask(() => link.dispatchEvent(event));
      } },
    });
    const { preloadResultPageStyles } = await import('../../src/app/components/result/preload-result');
    preloadResultPageStyles();
    await waitFor(() => attempts.get('../../../styles/result-workbench.css?url') === 1);
    await nextTask();
    preloadResultPageStyles();
    await waitFor(() => requests.length === 2);
    await nextTask();
    assert.equal(attached.size, 0);
    preloadResultPageStyles();
    await waitFor(() => requests.length === 4);
    await nextTask();
    assert.equal(attached.size, 2);
    assert.deepEqual(requests.slice(2), ['/assets/result-workbench.css', '/assets/bazi-classics.css']);
  });

  test('运势只读取完整报告，备份跳过坏 JSON 和错误结构，并保留有效报告', async (t) => {
    const { storage } = installStorage(t);
    const reports = 'mingyu.v2.fortune.reports';
    const prefs = 'mingyu_workspace_preferences_v5';
    const external = 'mingyu.v2.externalAiJump.v1';
    const rules = 'mingyu:global-rules:v1';
    const good = { messages: [{ role: 'assistant', content: '报告', reasoning: '思考过程' }], status: '完成', updatedAt: 1 };
    const mixed = JSON.stringify({
      good,
      wrongRole: { ...good, messages: [{ role: 'tool', content: '报告' }] },
      wrongContent: { ...good, messages: [{ role: 'assistant', content: {} }] },
      wrongReasoning: { ...good, messages: [{ role: 'assistant', content: '报告', reasoning: [] }] },
      wrongArray: { ...good, messages: {} },
      nil: null,
    });
    storage.setItem(reports, mixed);
    assert.deepEqual(readSavedFortuneReports(), { good });
    for (const key of [prefs, external, rules]) storage.setItem(key, '原来的设置');
    const backup = encodeBackupPayload({
      [reports]: mixed, [prefs]: '{bad', [external]: '{"enabled":true,"clients":[null]}',
      [rules]: '{"time":[]}', 'mingyu.v2.drawerPinned': '1',
    });
    const summary = await importLocalDataBackupAsync(JSON.stringify(backup), storage);
    assert.equal(summary.settingsRestored, 1);
    assert.deepEqual(new Set(summary.failedItems), new Set([reports, prefs, external, rules]));
    assert.equal(storage.getItem(reports), mixed);
    assert.deepEqual(readSavedFortuneReports(), { good });
    for (const key of [prefs, external, rules]) assert.equal(storage.getItem(key), '原来的设置');
  });

  test('备份导入持有对话写锁并保留先提交的对话', async (t) => {
    const { storage } = installStorage(t);
    const clipboard = createEmptyAgentSession(null);
    const live = createEmptyAgentSession(null);
    let callback: (() => void) | undefined;
    setGlobal(t, 'navigator', { locks: {
      request<T>(key: string, write: () => T): Promise<T> {
        assert.equal(key, AGENT_SESSIONS_STORAGE_KEY);
        return new Promise((resolve) => { callback = () => resolve(write()); });
      },
    } });
    const importing = importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({
      [AGENT_SESSIONS_STORAGE_KEY]: JSON.stringify([clipboard]),
    })), storage);
    assert.ok(callback);
    assert.equal(storage.getItem(AGENT_SESSIONS_STORAGE_KEY), null);
    commitAgentSessions(() => [live], storage);
    callback();
    assert.equal((await importing).chatSessionsAdded, 1);
    assert.deepEqual(new Set(loadAgentSessions(storage).map(({ id }) => id)), new Set([clipboard.id, live.id]));
  });

  test('存储满时保留原档案和设置，离线下载停止继续取资源', async (t) => {
    const { storage, denied, notices } = installStorage(t);
    const { upsertPersonalCase } = await import('../../src/web/workspace/cases-store');
    const original = upsertPersonalCase({ name: '原档案' });
    const raw = storage.getItem(PERSONAL_CASES_STORAGE_KEY);
    denied.add(PERSONAL_CASES_STORAGE_KEY);
    assert.throws(() => upsertPersonalCase({ name: '编辑' }, original.id), /存储空间/);
    assert.equal(storage.getItem(PERSONAL_CASES_STORAGE_KEY), raw);
    assert.ok(notices.some((message) => message.includes('档案保存失败')));

    const theme = 'mingyu-theme-mode';
    storage.setItem(theme, 'dark');
    denied.add(theme);
    const summary = await importLocalDataBackupAsync(JSON.stringify(encodeBackupPayload({ [theme]: 'light' })), storage);
    assert.deepEqual(summary.failedItems, [theme]);
    assert.equal(summary.settingsRestored, 0);
    assert.equal(storage.getItem(theme), 'dark');

    const manifest = { version: 'a1b2c3d4', coreAssets: ['one', 'two', 'three', 'four', 'five'].map((name) => ({
      url: `/assets/${name}.js`, bytes: 10,
    })) } as PwaOfflineManifest;
    const cacheStorage = {
      keys: async () => [],
      open: async () => ({ match: async () => undefined, put: async () => { throw new DOMException('test quota', 'QuotaExceededError'); } }),
    } as unknown as CacheStorage;
    const fetched: string[] = [];
    const result = await downloadOfflinePack(manifest, 'core', undefined, {
      cacheStorage, concurrency: 2,
      fetcher: async (url) => {
        fetched.push(String(url));
        return new Response('export default 1', { headers: { 'content-type': 'text/javascript' } });
      },
    });
    assert.deepEqual(result, { downloaded: 0, skipped: 0, failed: 1 });
    assert.deepEqual(fetched, ['/assets/one.js', '/assets/two.js']);
    assert.ok(notices.some((message) => message.includes('存储空间已满')));
  });

  test('检查 PWA 更新超时或结束时移除本次监听', async (t) => {
    const listeners = new Set<EventListenerOrEventListenerObject>();
    const timers = new Map<number, () => void>();
    let installing: EventTarget & { state: string };
    const registration = Object.assign(new EventTarget(), {
      installing: null as typeof installing | null,
      waiting: null,
      async update() {
        installing = Object.assign(new EventTarget(), { state: 'installing' });
        const add = installing.addEventListener.bind(installing);
        const remove = installing.removeEventListener.bind(installing);
        installing.addEventListener = (type, listener, options) => {
          if (listener) listeners.add(listener);
          add(type, listener, options);
        };
        installing.removeEventListener = (type, listener, options) => {
          if (listener) listeners.delete(listener);
          remove(type, listener, options);
        };
        this.installing = installing;
      },
    });
    let timerId = 0;
    setGlobal(t, 'setTimeout', (callback: () => void) => { timers.set(++timerId, callback); return timerId; });
    setGlobal(t, 'clearTimeout', (id: number) => { timers.delete(id); });
    setGlobal(t, 'navigator', { serviceWorker: {
      controller: {},
      getRegistration: async () => registration,
    } });

    const timeout = checkForPwaUpdate();
    await waitFor(() => timers.size === 1);
    assert.equal(listeners.size, 1);
    timers.values().next().value!();
    assert.equal(await timeout, 'up-to-date');
    assert.equal(listeners.size, 0);

    const success = checkForPwaUpdate();
    await waitFor(() => timers.size === 1);
    installing!.state = 'installed';
    registration.waiting = installing;
    installing!.dispatchEvent(new Event('statechange'));
    assert.equal(await success, 'update-available');
    assert.equal(listeners.size, 0);
    assert.equal(timers.size, 0);
  });

  test('档案达到上限后保留置顶记录并提示淘汰', async (t) => {
    const { storage, notices } = installStorage(t);
    const { upsertPersonalCase, loadPersonalCases } = await import('../../src/web/workspace/cases-store');
    const cases = Array.from({ length: 200 }, (_, index) => createDefaultPersonalCase({
      id: `case-${index}`, name: `档案 ${index}`, pinned: index === 0,
      updatedAt: new Date(index * 1000).toISOString(), lastUsedAt: new Date(index * 1000).toISOString(),
    }));
    storage.setItem(PERSONAL_CASES_STORAGE_KEY, JSON.stringify(cases));
    const added = upsertPersonalCase({ name: '新档案' });
    const ids = new Set(loadPersonalCases().map(({ id }) => id));
    assert.equal(ids.size, 200);
    assert.ok(ids.has(added.id));
    assert.ok(ids.has('case-0'));
    assert.ok(!ids.has('case-1'));
    assert.ok(notices.some((message) => message.includes('已移除')));
  });

  test('数字能量校验沿用全角、空白、连字符与长度规则', () => {
    const error = (value: string) => validateNumberEnergyInput(normalizeNumberEnergyInput(value));
    assert.equal(error('Ａ － １'), null);
    assert.equal(error('1-'.repeat(64)), null);
    assert.match(error('1'.repeat(65))!, /64/);
    assert.match(error(' - ')!, /64/);
    assert.match(error('中文'), /数字或英文字母/);
  });

  // Run the component and hook callbacks without a DOM or a new React renderer dependency.
  function createHookHarness() {
    let cursor = 0;
    const slots: unknown[] = [];
    const cleanups = new Map<number, () => void>();
    const effects: Array<() => void> = [];
    const remember = <T>(slot: number, read: () => T): T => {
      if (!(slot in slots)) slots[slot] = read();
      return slots[slot] as T;
    };
    const changed = (old: readonly unknown[] | undefined, deps: readonly unknown[] | undefined) =>
      !old || !deps || old.length !== deps.length || old.some((value, index) => !Object.is(value, deps[index]));

    const useMemo = <T>(read: () => T, deps: readonly unknown[]): T => {
      const slot = cursor++;
      const entry = remember(slot, () => ({ value: read(), deps }));
      if (changed(entry.deps, deps)) Object.assign(entry, { value: read(), deps });
      return entry.value;
    };
    const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
      const slot = cursor++;
      if (!changed(slots[slot] as readonly unknown[] | undefined, deps)) return;
      slots[slot] = deps;
      effects.push(() => {
        cleanups.get(slot)?.();
        const cleanup = run();
        if (cleanup) cleanups.set(slot, cleanup);
        else cleanups.delete(slot);
      });
    };
    return {
      hooks: {
        useState<T>(initial: T | (() => T)) {
          const slot = cursor++;
          const value = remember(slot, () => typeof initial === 'function' ? (initial as () => T)() : initial);
          return [value, (next: T | ((old: T) => T)) => {
            slots[slot] = typeof next === 'function' ? (next as (old: T) => T)(slots[slot] as T) : next;
          }];
        },
        useRef: <T>(current: T) => remember(cursor++, () => ({ current })),
        useMemo,
        useCallback: <T>(fn: T, deps: readonly unknown[]) => useMemo(() => fn, deps),
        useEffect,
        useLayoutEffect: useEffect,
        forwardRef: <T>(render: T) => ({ render }),
        useImperativeHandle<T>(ref: { current: T | null }, read: () => T, deps: readonly unknown[]) {
          useEffect(() => {
            ref.current = read();
            return () => { ref.current = null; };
          }, deps);
        },
      },
      render<T>(render: () => T): T {
        cursor = 0;
        const output = render();
        for (const effect of effects.splice(0)) effect();
        return output;
      },
      unmount() {
        for (const cleanup of cleanups.values()) cleanup();
        cleanups.clear();
      },
    };
  }

  function mockDirectImports(
    t: TestContext,
    parent: string,
    replacements: Record<string, object>,
  ) {
    const key = `trackC:${parent}`;
    setGlobal(t, key, replacements);
    const hook = registerHooks({
      resolve(specifier, context, next) {
        if (context.parentURL?.includes(parent) && Object.hasOwn(replacements, specifier)) {
          const target = `globalThis[${JSON.stringify(key)}][${JSON.stringify(specifier)}]`;
          const source = Object.keys(replacements[specifier]!).map((name) =>
            `export const ${name} = ${target}.${name};`).join('\n');
          return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
        }
        return next(specifier, context);
      },
    });
    t.after(() => hook.deregister());
  }

  test('单盘缓存过滤损坏消息，切换盘面卸载时中止旧追问并保护两个命例', async (t) => {
    const { storage } = installStorage(t);
    const calls: Array<{
      messages: Array<{ content: string }>; signal: AbortSignal; model: string;
      reply: ReturnType<typeof deferred<Response>>;
    }> = [];
    setGlobal(t, 'fetch', async (input: RequestInfo | URL, init: RequestInit) => {
      assert.equal(String(input), 'https://model.example/v1/chat/completions');
      const { messages, model } = JSON.parse(String(init.body));
      const reply = deferred<Response>();
      calls.push({ messages, signal: init.signal!, model, reply });
      return reply.promise;
    });
    assert.equal(setWebAiMode('custom', true), true);
    const configure = (model: string) => assert.equal(
      writeWebAiConfig({ baseUrl: 'https://model.example/v1', model }), true,
    );
    const finish = (index: number, content: string) => {
      const frame = { choices: [{ delta: { content }, finish_reason: 'stop' }] };
      calls[index]!.reply.resolve(new Response(
        `data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`,
        { headers: { 'content-type': 'text/event-stream' } },
      ));
    };
    const saved = loadStoredSingleReadings;
    const submitted = (index: number) => calls[index]!.messages.map(({ content }) =>
      content.split('\n\n【本次发送时间（UTC）】\n')[0]);
    const aPrompt = '盘面提示 A';
    const bPrompt = '盘面提示 B';
    configure('model-A');
    const firstA = mountSingleReading(t, aPrompt);
    firstA.start();
    finish(0, 'A 的原回答');
    await waitFor(() => saved()[0]?.messages[0]?.content === 'A 的原回答');
    const a = saved()[0]!;
    firstA.dispose();

    configure('model-B');
    const firstB = mountSingleReading(t, bPrompt);
    firstB.start();
    finish(1, 'B 的原回答');
    await waitFor(() => saved()[0]?.messages[0]?.content === 'B 的原回答');
    const b = saved()[0]!;
    assert.notEqual(a.key, b.key);
    assert.equal(b.messages[0]?.model, 'model-B');
    firstB.dispose();
    storage.setItem(SINGLE_READINGS_STORAGE_KEY, JSON.stringify([
      { ...a, messages: [{ role: 'assistant', content: { bad: true } }] },
      { ...b, key: 'bad-role', messages: [{ role: 'tool', content: '作废' }] },
      { ...b, key: 'bad-reasoning', messages: [{ role: 'assistant', content: '作废', reasoning: 42 }] },
      b, a,
    ]));
    assert.deepEqual(saved(), [b, a]);

    const restoredA = mountSingleReading(t, aPrompt);
    restoredA.ask('继续追问 A');
    assert.deepEqual(submitted(2), [ONLINE_REPORT_FORMAT_RULE, aPrompt, 'A 的原回答', '继续追问 A']);
    restoredA.dispose();
    assert.equal(calls[2]!.signal.aborted, true);
    finish(2, '迟到的 A 回复');
    await nextTask();
    assert.deepEqual(saved(), [b, a]);

    configure('model-C');
    const restoredB = mountSingleReading(t, bPrompt);
    restoredB.ask('继续追问 B');
    assert.deepEqual(submitted(3), [ONLINE_REPORT_FORMAT_RULE, bPrompt, 'B 的原回答', '继续追问 B']);
    assert.equal(calls[3]!.model, 'model-C');
    finish(3, 'B 的新回复');
    await waitFor(() => saved()[0]?.messages.at(-1)?.content === 'B 的新回复');
    assert.equal(saved().length, 2);
    assert.deepEqual(saved()[0]!.messages.map(({ model }) => model), ['model-B', undefined, 'model-C']);
    assert.deepEqual(saved()[1], a);
    restoredB.dispose();
  });

  test('停止可以抢在占位消息提交前生效，切换会话后的旧请求无法干扰新轮次，增量按帧发布', async (t) => {
    const { storage } = installStorage(t);
    const a = createEmptyAgentSession(null);
    const b = createEmptyAgentSession(null);
    commitAgentSessions(() => [a, b], storage);

    const firstLock = deferred<void>();
    let lockCalls = 0;
    setGlobal(t, 'navigator', { locks: {
      async request<T>(_key: string, write: () => T) {
        if (++lockCalls === 1) await firstLock.promise;
        return write();
      },
    } });

    const harness = createHookHarness();
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    setGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++frameId, callback);
      return frameId;
    });
    setGlobal(t, 'cancelAnimationFrame', (id: number) => frames.delete(id));
    const renderFrame = (time: number) => {
      const scheduled = [...frames.values()];
      frames.clear();
      for (const callback of scheduled) callback(time);
    };

    const runs: Array<{
      signal: AbortSignal; callbacks: RunAgentTurnCallbacks;
      reply: ReturnType<typeof deferred<{ finalContent: string; finishReason: string; toolTraces: []; nextApiHistory: [] }>>;
    }> = [];
    mockDirectImports(t, 'useAgentChat.ts?agent-stream-recovery', {
      react: harness.hooks,
      '../../web/web-agent': {
        runAgentTurn: ({ signal, callbacks }: { signal: AbortSignal; callbacks: RunAgentTurnCallbacks }) => {
          const reply = deferred<{ finalContent: string; finishReason: string; toolTraces: []; nextApiHistory: [] }>();
          runs.push({ signal, callbacks, reply });
          return reply.promise;
        },
        compressApiHistoryToolOutputs: (messages: unknown) => messages,
      },
    });
    const { useAgentChat } = await import(new URL('../../src/app/hooks/useAgentChat.ts?agent-stream-recovery', import.meta.url).href);
    const view = () => harness.render(() => useAgentChat({
      initialChatSessionId: a.id, activeRoute: 'home', activeDomainHint: 'home', personalCases: [],
    }));
    const pending = view().handleAgentSendMessage('写入前停止');
    assert.equal(view().agentRunning, true);
    view().handleAgentStop();
    assert.equal(view().agentRunning, false);
    firstLock.resolve();
    await pending;
    assert.equal(runs.length, 0);
    assert.equal(view().activeAgentSession?.messages.at(-1)?.status, 'stopped');

    const oldTurn = view().handleAgentSendMessage('旧会话');
    await waitFor(() => runs.length === 1);
    const emit = (index: number, content: string) => runs[index]!.callbacks.onAssistantUpdate({
      content, toolTraces: [],
    });
    emit(0, '旧会话已收到的内容');
    assert.equal(frames.size, 1);
    view().setActiveAgentSessionId(b.id);
    assert.equal(runs[0]!.signal.aborted, true);
    assert.equal(frames.size, 0);
    assert.equal(view().agentRunning, false);

    const newTurn = view().handleAgentSendMessage('新会话');
    await waitFor(() => runs.length === 2);
    for (let i = 1; i <= 50; i++) emit(1, '字'.repeat(i));
    const lastReply = () => view().activeAgentSession?.messages.at(-1);
    assert.equal(frames.size, 1);
    assert.equal(lastReply()?.content, '');
    renderFrame(0);
    assert.equal(lastReply()?.content.length, 50);
    emit(1, '字'.repeat(51));
    renderFrame(16);
    assert.equal(lastReply()?.content.length, 50);
    renderFrame(34);
    assert.equal(lastReply()?.content.length, 51);
    emit(1, '字'.repeat(52));

    runs[0]!.reply.resolve({ finalContent: '不应覆盖已停止的内容', finishReason: 'stop', toolTraces: [], nextApiHistory: [] });
    await oldTurn;
    assert.equal(view().agentRunning, true);
    assert.equal(lastReply()?.content.length, 51);
    assert.equal(lastReply()?.status, 'streaming');
    const oldMessage = view().agentSessions.find(({ id }) => id === a.id)?.messages.at(-1);
    assert.equal(oldMessage?.status, 'stopped');
    assert.equal(oldMessage?.content, '旧会话已收到的内容');

    runs[1]!.reply.resolve({ finalContent: '完整的新回答', finishReason: 'stop', toolTraces: [], nextApiHistory: [] });
    await newTurn;
    assert.equal(view().agentRunning, false);
    assert.equal(lastReply()?.status, 'done');
    assert.equal(lastReply()?.content, '完整的新回答');
    assert.equal(frames.size, 0);
    harness.unmount();
  });

  test('超过前 30 条镜像的 IndexedDB 提交、导入和删除也会跨标签同步', async (t) => {
    const { storage, windowTarget } = installStorage(t);
    const meta = new Map<string, DivinationRecord>();
    const originals = new Map<string, { id: string; result: unknown }>();
    const request = <T>(read: () => T) => {
      const req = { result: undefined as T | undefined, onsuccess: undefined as (() => void) | undefined };
      queueMicrotask(() => {
        req.result = read();
        req.onsuccess?.();
      });
      return req;
    };
    const database = {
      transaction(_stores: unknown, mode: string) {
        const tx = {
          oncomplete: undefined as (() => void) | undefined,
          onabort: undefined as (() => void) | undefined,
          abort: () => tx.onabort?.(),
          objectStore(name: string) {
            const rows: Map<string, { id: string }> = name === 'divination_records' ? meta : originals;
            return {
              getAll: () => request(() => [...rows.values()]),
              get: (id: string) => request(() => rows.get(id)),
              put: (row: { id: string }) => rows.set(row.id, row),
              delete: (id: string) => rows.delete(id),
            };
          },
        };
        if (mode === 'readwrite') setImmediate(() => tx.oncomplete?.());
        return tx;
      },
    };
    setGlobal(t, 'indexedDB', { open: () => request(() => database) });

    const channelName = 'mingyu:history-sync';
    const pings: string[] = [];
    const channels: EventTarget[] = [];
    let deliverBroadcasts = true;
    class MockBroadcastChannel extends EventTarget {
      constructor(name: string) {
        super();
        assert.equal(name, channelName);
        channels.push(this);
      }
      postMessage(data: string) {
        pings.push(data);
        if (!deliverBroadcasts) return;
        for (const channel of channels) {
          if (channel !== this) channel.dispatchEvent(new MessageEvent('message', { data }));
        }
      }
    }
    setGlobal(t, 'BroadcastChannel', MockBroadcastChannel);

    // Give each tab its own module state and history cache, while sharing browser storage.
    const writer = await import('../../src/web/workspace/cases-store?track-c-writer');
    const reader = await import('../../src/web/workspace/cases-store?track-c-reader');
    const head = Array.from({ length: 30 }, (_, i): DivinationRecord => ({
      id: `head-${i}`, type: 'divination', method: 'liuyao', methodLabel: '六爻',
      question: `记录 ${i}`, inputJson: '{}', caseId: null,
      createdAt: new Date(Date.UTC(2200, 0, i + 1)).toISOString(),
      updatedAt: new Date(Date.UTC(2200, 0, i + 1)).toISOString(),
    }));
    assert.equal((await writer.importDivinationRecords(head)).added, 30);
    assert.equal((await reader.ensureDivinationHistoryReady()).length, 30);
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);

    const original = { summary: { title: '镜像外的原盘' }, prompt: { text: '原盘' }, data: {} };
    const hidden = await writer.saveDivinationRecord({
      id: 'hidden', method: 'liuyao', caseId: null, inputJson: '{}', question: '镜像外的记录', result: original,
    });
    assert.equal(hidden?.id, 'hidden');
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
    assert.equal((await reader.ensureDivinationHistoryReady()).length, 31);
    assert.deepEqual(await reader.loadDivinationRecordResult('hidden'), original);

    const imported = { ...head[0]!, id: 'imported', createdAt: '2000-01-01', updatedAt: '2000-01-01' };
    assert.equal((await writer.importDivinationRecords([imported])).added, 1);
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
    assert.equal((await reader.ensureDivinationHistoryReady()).length, 32);

    deliverBroadcasts = false;
    await writer.deleteDivinationRecord('hidden');
    assert.equal(storage.getItem(DIVINATION_RECORDS_STORAGE_KEY), null);
    assert.equal((await reader.ensureDivinationHistoryReady()).length, 32);
    windowTarget.dispatchEvent(Object.assign(new Event('storage'), {
      key: channelName,
      newValue: storage.getItem(channelName),
    }));
    assert.equal((await reader.ensureDivinationHistoryReady()).length, 31);
    assert.equal(await reader.loadDivinationRecordResult('hidden'), undefined);
    assert.equal(pings.length, 4);
    assert.equal(storage.getItem(channelName), pings.at(-1));
    assert.ok(pings.every((ping, index) => index === 0 ||
      Number(ping.split(':')[0]) > Number(pings[index - 1]!.split(':')[0])));
  });

  test('新对话草稿保留在内存，刷新从校验后的活动会话恢复', async (t) => {
    const { storage, windowTarget } = installStorage(t);
    Object.assign(windowTarget, { history: { replaceState() {} } });
    const existing = Array.from({ length: 25 }, (_, index) => ({
      ...createEmptyAgentSession(),
      messages: [{ id: `old-${index}`, role: 'user' as const, content: '已保存问题', createdAt: '2025-02-01' }],
    }));
    commitAgentSessions(() => existing, storage);
    const activeKey = 'mingyu.v2.agent.activeSessionId';
    storage.setItem(activeKey, existing[1]!.id);
    const before = storage.getItem(AGENT_SESSIONS_STORAGE_KEY);
    const harness = createHookHarness();
    mockDirectImports(t, 'useAgentChat.ts?batch1-draft', { react: harness.hooks });
    const { useAgentChat } = await import('../../src/app/hooks/useAgentChat.ts?batch1-draft');
    const view = () => harness.render(() => useAgentChat({
      activeRoute: 'chat', activeDomainHint: 'home', personalCases: [],
    }));
    assert.equal(view().activeAgentSession?.id, existing[1]!.id);
    view().handleAgentNewChat();
    const draft = view().activeAgentSession;
    assert.deepEqual(draft?.messages, []);
    assert.equal(storage.getItem(activeKey), existing[1]!.id);
    assert.equal(storage.getItem(AGENT_SESSIONS_STORAGE_KEY), before);
    await view().handleAgentSendMessage('新问题');
    assert.equal(storage.getItem(AGENT_SESSIONS_STORAGE_KEY), before);
    assert.equal(view().activeAgentSession?.id, draft?.id);
    assert.deepEqual(view().activeAgentSession?.messages, []);
    harness.unmount();
  });

  test('每日一卦同时确认历史和当日本地键，重试沿用已提交的原盘', async (t) => {
    const { storage, denied } = installStorage(t);
    const harness = createHookHarness();
    const dailyKey = 'mingyu.v2.daily-hexagram.v1';
    let calculations = 0;
    let failHistory = true;
    let committed: { id: string; method: string; result: unknown; createdAt: string } | undefined;
    mockDirectImports(t, 'DailyHexagramCard.tsx', {
      react: harness.hooks,
      '../../../workers/calc-runner': {
        runCalculateInBackground: async () => {
          calculations++;
          return { data: { originalName: '乾为天', yaoArray: [7, 7, 7, 7, 7, 7] }, prompt: { text: '提示词' } };
        },
      },
      '../../../web/workspace/cases-store': {
        ensureDivinationHistoryReady: async () => committed ? [committed] : [],
        loadDivinationRecordResultAtRevision: async () => committed?.result,
        saveDivinationRecord: async (entry: NonNullable<typeof committed>) => {
          if (failHistory) return null;
          committed = { ...entry, createdAt: '2025-02-01T12:00:00Z' };
          return committed;
        },
      },
    });
    const { DailyHexagramCard } = await import('../../src/app/components/fortune/DailyHexagramCard');
    const selected: unknown[] = [];
    const onHexagramChange = (value: unknown) => selected.push(value);
    const view = () => harness.render(() => DailyHexagramCard({
      todayStr: '2025-02-01', todayLabel: '2月1日', onHexagramChange,
    }));
    const findButton = (tree: unknown): (() => void) | undefined => {
      if (Array.isArray(tree)) return tree.map(findButton).find(Boolean);
      if (tree && typeof tree === 'object' && 'props' in tree) {
        const props = tree.props as { onClick?: () => void; type?: string; children?: unknown };
        if (props.type === 'button' && props.onClick) return props.onClick;
        return findButton(props.children);
      }
    };
    const cast = async () => {
      const click = findButton(view());
      assert.ok(click);
      click();
      await nextTask();
    };
    await cast();
    assert.equal(storage.getItem(dailyKey), null);
    assert.equal(committed, undefined);
    failHistory = false;
    denied.add(dailyKey);
    await cast();
    assert.ok(committed);
    assert.equal(storage.getItem(dailyKey), null);
    denied.delete(dailyKey);
    await cast();
    assert.equal(calculations, 2);
    assert.equal(storage.getItem(dailyKey), JSON.stringify(selected.at(-1)));
    harness.unmount();
  });
});
