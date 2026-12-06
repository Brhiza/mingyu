import assert from 'node:assert/strict';

import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DIVINATION_RECORDS_STORAGE_KEY, decodeCompatibilityRecord, decodePersonalCase, mergeArrayById } from '../../src/web/workspace/case-codec';
import { decodeDivinationHistory, decodeDivinationRecord, encodeDivinationRecord, matchesHistoryIdentity } from '../../src/web/workspace/divination-codec';
import { BACKUP_FORMAT_TAG, BACKUP_SCHEMA_VERSION, encodeBackupPayload, parseAndValidateBackupPayload } from '../../src/web/workspace/workspace-migrations';
import {
  createHistoryWriteQueue, migrateLegacyLocalHistoryToDb, readLocalValue, updateHistoryBatchInDb, writeLocalJson,
} from '../../src/web/workspace/history-tx';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../../src/web/workspace/history-db';
import { importDivinationRecords, loadDivinationRecordResult, saveDivinationRecord } from '../../src/web/workspace/cases-store';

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
