import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import vm from 'node:vm';
import { calculate } from '../src/core';
import {
  deleteDivinationRecord, loadDivinationRecordResult, saveDivinationRecord,
  upsertCompatibilityRecord, upsertPersonalCase,
} from '../src/v2-ui/cases-store';
import { buildLocalDataBackupAsync, importLocalDataBackup, importLocalDataBackupAsync } from '../src/v2-ui/data-backup';
import {
  ACTIVE_CASE_ID_STORAGE_KEY, COMPATIBILITY_RECORDS_STORAGE_KEY, DIVINATION_RECORDS_STORAGE_KEY,
  MAX_DIVINATION_RECORDS, PERSONAL_CASES_STORAGE_KEY, encodeBackupPayload,
} from '../src/v2-ui/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';
import { renderBaziBoard } from '../src/web-boards/bazi-board';
import { renderMingluWikiBoard } from '../src/web-boards/minglu-wiki-board';
import { createResultPageController } from '../src/v2-ui/result-page';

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
  const local = importLocalDataBackup(data, storage);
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

test('降级保存和备份重写保留 replaces，重新读取时屏蔽被替换原盘', async (t) => {
  const storage = memoryStorage(t);
  const old = row('old');
  const { db, results } = memoryHistoryDb(t, [old]);
  results.set('old', { id: 'old', result: plot('old') });
  db.failWrites = true;
  const saved = await saveDivinationRecord({ ...old, id: 'replacement', result: plot('old') });
  assert.equal(saved?.id, 'replacement');
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!)[0].replaces, ['old']);

  // 降级环境可直接导入到同一个 localStorage 镜像。
  const restored = importLocalDataBackup(backup([row('other'), old]), storage);
  assert.equal(restored.historyAdded, 1);
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!).find(({ id }: { id: string }) => id === 'replacement').replaces, ['old']);
  db.failWrites = false;
  await saveDivinationRecord({ ...row('new'), result: plot('new') });
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!).find(({ id }: { id: string }) => id === 'replacement').replaces, ['old']);
  assert.equal(await loadDivinationRecordResult('old'), undefined);
  const exported = JSON.parse((await buildLocalDataBackupAsync(storage)).items[historyKey]);
  assert.deepEqual(exported.map(({ id }: { id: string }) => id).sort(), ['new', 'other', 'replacement']);
});

test('在 IndexedDB 提交过程中接纳另一个标签页新增的镜像盘并应用删除集合', async (t) => {
  const storage = memoryStorage(t);
  const { db, meta } = memoryHistoryDb(t, [row('deleted')]);
  storage.setItem(historyKey, JSON.stringify([
    { ...row('deleted'), fullResult: plot('deleted') },
    { ...row('other-tab-deleted'), fullResult: plot('other-tab-deleted') },
  ]));
  db.beforeCommit = () => {
    storage.setItem(historyKey, JSON.stringify([
      { ...row('deleted'), fullResult: plot('deleted') },
      { ...row('other-tab-added'), fullResult: plot('other-tab-added') },
    ]));
  };
  const visible = await deleteDivinationRecord('deleted');
  assert.equal(meta.has('deleted'), false);
  assert.deepEqual(visible.map(({ id }) => id), ['other-tab-added']);
  assert.deepEqual(JSON.parse(storage.getItem(historyKey)!).map(({ id }: { id: string }) => id), ['other-tab-added']);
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

test('连续 SW 升级离线读取上一构建的旧数据，下一轮清除更早的构建分片', async () => {
  const origin = 'https://mingyu.example';
  type CacheKey = string | { url: string };
  const url = (request: CacheKey) => new URL(typeof request === 'string' ? request : request.url, origin);
  const buckets = new Map<string, Map<string, Response>>();
  const caches = {
    keys: async () => [...buckets.keys()],
    delete: async (name: string) => buckets.delete(name),
    async open(name: string) {
      const bucket = buckets.get(name) ?? new Map<string, Response>();
      buckets.set(name, bucket);
      return {
        keys: async () => [...bucket.keys()].map((key) => ({ url: key })),
        match: async (request: CacheKey) => bucket.get(url(request).href)?.clone(),
        put: async (request: CacheKey, response: Response) => { bucket.set(url(request).href, response.clone()); },
        delete: async (request: CacheKey) => bucket.delete(url(request).href),
      };
    },
  };
  let offline = false;
  const networkReads: string[] = [];
  const fetch = async (input: CacheKey) => {
    const { pathname } = url(input);
    networkReads.push(pathname);
    if (offline) throw new Error('offline');
    if (pathname.endsWith('.json')) return Response.json({ pathname });
    if (pathname.endsWith('.png')) return new Response('img', { headers: { 'content-type': 'image/png' } });
    if (pathname.endsWith('.js')) return new Response('js', { headers: { 'content-type': 'application/javascript' } });
    if (pathname.endsWith('.webmanifest')) return Response.json({});
    return new Response('<div id="v2-workspace-root"></div><script type="module" src="/assets/index.js"></script>',
      { headers: { 'content-type': 'text/html' } });
  };

  const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  function startWorker(version: string, prefix: string, legacy = false) {
    const listeners = new Map<string, (event: unknown) => void>();
    const worker = source.replace("'__MINGYU_SW_VERSION__'", JSON.stringify(version))
      .replace("'__MINGYU_DATA_PREFIXES__'", JSON.stringify([prefix]));
    vm.runInNewContext(legacy ? worker.replace(/^\s*files\.push\(\[DATA_PREFIX_MANIFEST,[^\n]*\n/m, '') : worker, {
      URL, Response, caches, fetch,
      self: {
        location: { origin }, clients: { claim: async () => {} },
        addEventListener: (event: string, callback: (event: unknown) => void) => listeners.set(event, callback),
      },
    });
    const lifecycle = (event: string) => {
      let pending!: Promise<void>;
      listeners.get(event)!({ waitUntil: (promise: Promise<void>) => { pending = promise; } });
      return pending;
    };
    return {
      install: () => lifecycle('install'),
      activate: () => lifecycle('activate'),
      request(path: string) {
        let response!: Promise<Response>;
        listeners.get('fetch')!({
          request: { url: url(path).href, method: 'GET' },
          respondWith: (promise: Promise<Response>) => { response = promise; },
        });
        return response;
      },
    };
  }

  const previousPath = '/character-data/old/segment.json';
  const legacyVersion = startWorker('old', '/character-data/old/', true);
  await legacyVersion.install();
  await legacyVersion.activate();
  await legacyVersion.request(previousPath);
  const currentPath = '/static-data/current/classics.json';
  const current = startWorker('current', '/static-data/current/');
  await current.install();
  await current.activate();
  await current.request(currentPath);

  offline = true;
  const requestsBefore = networkReads.length;
  // 重启 SW 全局上下文后缓存策略仍有效。
  const restarted = startWorker('current', '/static-data/current/');
  assert.deepEqual(await (await restarted.request(previousPath)).json(), { pathname: previousPath });
  assert.equal(networkReads.length, requestsBefore);
  offline = false;

  const next = startWorker('next', '/static-data/next/');
  await next.install();
  await next.activate();
  offline = true;
  assert.deepEqual(await (await next.request(currentPath)).json(), { pathname: currentPath });
  await assert.rejects(next.request(previousPath), /offline/);
});

class TestElement extends EventTarget {
  className = '';
  text = '';
  hidden = false;
  id = '';
  href = '';
  src = '';
  children: TestElement[] = [];
  parentElement?: TestElement;
  readonly attributes = new Map<string, string>();
  readonly classList = {
    contains: (name: string) => this.className.split(/\s+/).includes(name),
    add: (name: string) => this.classList.toggle(name, true),
    remove: (name: string) => this.classList.toggle(name, false),
    toggle: (name: string, present: boolean) => {
      const names = new Set(this.className.split(/\s+/).filter(Boolean));
      if (present) names.add(name);
      else names.delete(name);
      this.className = [...names].join(' ');
    },
  };

  constructor(readonly tag: string) { super(); }
  get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value: string) { this.replaceChildren(); this.text = value; }
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] ?? null; }
  get firstChild() { return this.firstElementChild; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = undefined;
  }
  appendChild(child: TestElement) {
    child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...children: TestElement[]) { children.forEach((child) => this.appendChild(child)); }
  prepend(child: TestElement) {
    this.appendChild(child);
    this.children.unshift(this.children.pop()!);
  }
  replaceChildren(...children: TestElement[]) {
    for (const child of this.children) child.parentElement = undefined;
    this.children = [];
    this.append(...children);
  }
  contains(child: TestElement): boolean { return this === child || this.children.some((node) => node.contains(child)); }
  click() { this.dispatchEvent(new Event('click')); }
  closest() { return null; }
  matches(selector: string) {
    if (selector.startsWith('.')) return selector.slice(1).split('.').every((part) => this.classList.contains(part));
    if (selector.startsWith('[')) return this.attributes.has(selector.slice(1, -1));
    return this.tag === selector;
  }
  querySelectorAll(selector: string): TestElement[] {
    return this.children.flatMap((child) => [
      ...(selector.split(',').some((part) => child.matches(part.trim())) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

function installDom(t: TestContext, withStyles = false) {
  class TestButton extends TestElement {}
  const createElement = (tag: string) => {
    const node = tag === 'button' ? new TestButton(tag) : new TestElement(tag);
    return withStyles ? Object.assign(node, { style: { setProperty() {} }, dataset: {} }) : node;
  };
  setGlobal(t, 'document', {
    createElement,
    createElementNS: (_ns: string, tag: string) => createElement(tag),
    createTextNode: (text: string) => Object.assign(createElement('#text'), { text }),
    querySelector: () => null,
    head: { append: (node: TestElement) => queueMicrotask(() => node.dispatchEvent(new Event('load'))) },
  });
  setGlobal(t, 'HTMLButtonElement', TestButton);
}

const birth = {
  year: 1990, month: 5, day: 15, timezone: 8,
  clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
} as const;

test('结果页渲染真实塔罗牌阵，极简 DOM 缺少 style 和 dataset 时仍呈现牌面', async (t) => {
  installDom(t);
  const css = registerHooks({
    load(url, context, nextLoad) {
      return new URL(url).pathname.endsWith('.css')
        ? { format: 'module', source: "export default '/board-test.css'", shortCircuit: true }
        : nextLoad(url, context);
    },
  });
  t.after(() => css.deregister());
  const input = {
    question: '问题', tarot: { spread: 'holyTriangle', manualCards: [{ id: 1, reversed: false }, { id: 2, reversed: true }, { id: 3, reversed: false }] },
  };
  const result = await calculate('tarot', input);
  const host = new TestElement('div');
  const changes: string[] = [];
  const controller = createResultPageController({
    container: host as unknown as HTMLElement, sharedAiPane: null,
    onBackToForm() {}, onActiveResultChange: (method) => changes.push(method),
  });
  await controller.openWithContext({ mode: 'divination', activeMethod: 'tarot', initialPayload: input, initialResult: result });
  assert.deepEqual(changes, ['tarot']);
  const images = host.querySelectorAll('.tarot-art-deck-img');
  assert.equal(images.length, 6);
  assert.ok(images.every((img) => img.src.startsWith('/cards/')));

  let finishCopy!: () => void;
  let delayedCopy = false;
  setGlobal(t, 'navigator', {
    clipboard: { writeText: () => delayedCopy ? new Promise<void>((resolve) => { finishCopy = resolve; }) : Promise.resolve() },
  });
  const copy = host.querySelector('.is-hero-copy');
  assert.ok(copy);
  copy.click();
  await Promise.resolve();
  assert.match(copy.textContent, /已复制/);
  delayedCopy = true;
  copy.click();
  controller.dispose();
  assert.match(copy.textContent, /复制提示词/);
  finishCopy();
  await Promise.resolve();
  assert.doesNotMatch(copy.textContent, /已复制/);
  assert.equal(host.querySelectorAll('.tarot-art-deck-img').length, 0);

  const inFlight = createResultPageController({
    container: host as unknown as HTMLElement, sharedAiPane: null,
    onBackToForm() {}, onActiveResultChange: (method) => changes.push(method),
  });
  const pending = inFlight.openWithContext({ mode: 'divination', activeMethod: 'tarot', initialPayload: input });
  inFlight.dispose();
  await pending;
  assert.deepEqual(changes, ['tarot']);
  assert.equal(host.querySelectorAll('.tarot-art-deck-img').length, 0);
});

test('命录没有 IntersectionObserver 时依然呈现章节，点击目录可更新高亮', async (t) => {
  installDom(t);
  setGlobal(t, 'IntersectionObserver', undefined);
  const result = await calculate('minglu', { question: '命录', birth, gender: 'male', referenceTime: '2026-06-15T04:00:00Z' });
  const host = new TestElement('div');
  assert.equal(renderMingluWikiBoard(host as unknown as HTMLElement, result), true);
  const chapters = host.querySelectorAll('.minglu-section-card');
  const links = host.querySelectorAll('.minglu-toc-pill');
  assert.ok(chapters.length > 1);
  assert.deepEqual(links.map((link) => link.href), chapters.map((chapter) => `#${chapter.id}`));
  assert.equal(links[0]?.classList.contains('is-active'), true);
  links[1]?.click();
  assert.equal(links[0]?.classList.contains('is-active'), false);
  assert.equal(links[1]?.classList.contains('is-active'), true);
});

test('八字盘面按所选节气月裁剪同一交节日的流时并标注半截时段', async (t) => {
  installDom(t, true);
  setGlobal(t, 'requestAnimationFrame', () => 1);
  const render = async (referenceTime: string) => {
    const host = new TestElement('div');
    const result = await calculate('bazi', { question: '流时', birth, gender: 'male', referenceTime });
    assert.equal(renderBaziBoard(host as unknown as HTMLElement, result), true);
    const strip = host.querySelectorAll('.bazi-fortune-strip').find((node) =>
      (node as TestElement & { dataset?: { rowKey?: string } }).dataset?.rowKey === 'hour');
    assert.ok(strip);
    return strip.children;
  };
  const before = await render('2026-11-07T00:00:00Z');
  assert.equal(before[0]?.querySelector('.bazi-fortune-top')?.textContent, '早子时');
  assert.match(before.at(-1)?.querySelector('.bazi-fortune-sub')?.textContent ?? '', /（交节）/);
  assert.ok(before.length < 13);

  const after = await render('2026-11-07T13:00:00Z');
  assert.match(after[0]?.querySelector('.bazi-fortune-sub')?.textContent ?? '', /（交节）/);
  assert.equal(after.at(-1)?.querySelector('.bazi-fortune-top')?.textContent, '晚子时');
  assert.ok(after.length < 13);
  assert.equal(before.at(-1)?.querySelector('.bazi-fortune-top')?.textContent,
    after[0]?.querySelector('.bazi-fortune-top')?.textContent);
  const endBefore = before.at(-1)?.querySelector('.bazi-fortune-sub')?.textContent.split('–')[1];
  const startAfter = after[0]?.querySelector('.bazi-fortune-sub')?.textContent.split('–')[0];
  assert.equal(endBefore, `${startAfter}（交节）`);
});
