import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { calculate } from '../src/core';
import { backToWorkspaceForm } from '../src/app/hooks/useWorkspaceResultActions';
import {
  createDefaultPersonalCase,
  deleteDivinationRecord,
  saveDivinationRecord,
} from '../src/v2-ui/cases-store';
import { buildLocalDataBackupAsync } from '../src/v2-ui/data-backup';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../src/v2-ui/history-codec';
import { HISTORY_META_STORE, HISTORY_RESULT_STORE } from '../src/v2-ui/history-db';
import { createResultPageController } from '../src/v2-ui/result-page';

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

class MiniElement extends EventTarget {
  className = '';
  text = '';
  id = '';
  href = '';
  src = '';
  hidden = false;
  children: MiniElement[] = [];
  parentElement?: MiniElement;
  readonly attributes = new Map<string, string>();
  readonly style = { setProperty() {} };
  readonly dataset: Record<string, string> = {};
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
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] ?? null; }
  get firstChild() { return this.firstElementChild; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = undefined;
  }
  appendChild(child: MiniElement) {
    child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...nodes: Array<MiniElement | string>) {
    for (const node of nodes) {
      const el = typeof node === 'string' ? Object.assign(new MiniElement('#text'), { text: node }) : node;
      this.appendChild(el);
    }
  }
  prepend(...nodes: Array<MiniElement | string>) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i]!;
      const el = typeof node === 'string' ? Object.assign(new MiniElement('#text'), { text: node }) : node;
      el.remove();
      el.parentElement = this;
      this.children.unshift(el);
    }
  }
  replaceChildren(...nodes: Array<MiniElement | string>) {
    for (const child of this.children) child.parentElement = undefined;
    this.children = [];
    this.append(...nodes);
  }
  contains(child: MiniElement): boolean { return this === child || this.children.some((n) => n.contains(child)); }
  closest() { return null; }
  get innerHTML() { return this.text; }
  set innerHTML(value: string) { this.replaceChildren(); this.text = value; }
  get textContent(): string {
    return this.tag === '#text' ? this.text : (this.text + this.children.map((c) => c.textContent).join(''));
  }
  set textContent(value: string) { this.replaceChildren(); this.text = value; }
  matches(selector: string): boolean {
    if (selector.startsWith('.')) return selector.slice(1).split('.').every((p) => this.classList.contains(p));
    if (selector.startsWith('[')) return this.attributes.has(selector.slice(1, -1));
    return this.tag === selector;
  }
  querySelectorAll(selector: string): MiniElement[] {
    return this.children.flatMap((child) => [
      ...(selector.split(',').some((part) => child.matches(part.trim())) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  click() { this.dispatchEvent(new Event('click')); }
}

test('R16-1: localStorage.getItem 抛错时 IndexedDB 保存、全量备份导出与删除仍正常工作', async (t) => {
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
  assert.equal(meta.has(record.id), false);
});

test('R16-2: 合盘懒加载 payloadBuilder 后在持久化前重新执行表单校验', () => {
  const source = readFileSync(new URL('../src/app/hooks/useWorkspaceExecution.ts', import.meta.url), 'utf8');
  const submitStart = source.indexOf('const handleChartSubmit = async () =>');
  const submitEnd = source.indexOf('const handleApplyShichenFromReverse =', submitStart);
  assert.ok(submitStart >= 0 && submitEnd > submitStart);
  const block = source.slice(submitStart, submitEnd);

  const importIdx = block.indexOf("await import('../../v2-ui/chart-payloads')");
  const revalidateIdx = block.indexOf('.validate()', importIdx);
  const persistIdx = block.indexOf('.persistIfRequested()', importIdx);
  assert.ok(importIdx >= 0);
  assert.ok(revalidateIdx > importIdx);
  assert.ok(persistIdx > revalidateIdx);
  assert.equal(block.slice(revalidateIdx, persistIdx).includes('await'), false);
});

test('R16-3: 移动端返回栈为空时从合盘结果返回表单保留 relationship 设置', async (t) => {
  class TestButton extends MiniElement {}
  const createElement = (tag: string) => tag === 'button' ? new TestButton(tag) : new MiniElement(tag);
  setGlobal(t, 'document', {
    createElement,
    createElementNS: (_ns: string, tag: string) => createElement(tag),
    createTextNode: (text: string) => Object.assign(createElement('#text'), { text }),
    querySelector: () => null,
    head: { append: (node: MiniElement) => queueMicrotask(() => node.dispatchEvent(new Event('load'))) },
  });
  setGlobal(t, 'HTMLButtonElement', TestButton);
  const css = registerHooks({
    load(url, context, nextLoad) {
      return new URL(url).pathname.endsWith('.css')
        ? { format: 'module', source: "export default '/r16-test.css'", shortCircuit: true }
        : nextLoad(url, context);
    },
  });
  t.after(() => css.deregister());

  const person = createDefaultPersonalCase({ id: 'p1', name: '甲', year: '1990', month: '5', day: '15', hour: '12', minute: '0' });
  const partner = createDefaultPersonalCase({ id: 'p2', name: '乙', year: '1992', month: '8', day: '20', hour: '14', minute: '30' });
  const input = {
    question: '事业合伙分析',
    person1: { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
    person2: { year: 1992, month: 8, day: 20, hour: 14, minute: 30, second: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
  };
  const initialResult = await calculate('astrolabe-synastry', input);

  const host = new MiniElement('div');
  const controller = createResultPageController({
    container: host as unknown as HTMLElement,
    sharedAiPane: null,
    onBackToForm() {},
  });
  await controller.openWithContext({
    mode: 'compatibility',
    activeMethod: 'astrolabe-synastry',
    person,
    partner,
    compatibilityRelationship: 'career',
    initialPayload: input,
    initialResult,
  });

  const viewState = controller.getResultViewState();
  assert.equal(viewState?.relationship, 'career');

  let restoredRelationship = '';
  let navigatedMethod = '';
  backToWorkspaceForm(
    {
      route: {
        activeDomainHint: 'personal-chart',
        setCompatibilityMethod: (m) => { navigatedMethod = m; },
        setCompatibilityEditSelf() {},
        setCompatRelationship: (rel) => { restoredRelationship = rel; },
        setPreferredPersonalChartTab() {},
        setCurrentDivinationMethod() {},
      },
      resultState: { lastResultContextRef: { current: { person, partner, viewState } } },
      navigation: { navigateToRoute() {}, navigateToUtilities() {} },
      dialogs: { setPartnerSeed() {} },
    },
    'astrolabe-synastry',
    'compatibility',
    viewState,
  );
  assert.equal(navigatedMethod, 'astrolabe-synastry');
  assert.equal(restoredRelationship, 'career');

  const navSource = readFileSync(
    new URL('../src/app/hooks/useWorkspaceBrowserNavigation.ts', import.meta.url),
    'utf8',
  );
  assert.match(
    navSource,
    /onBackToForm\(\s*activeMethod,\s*activeResultMetaRef\.current\.mode,\s*resultControllerRef\.current\?\.getResultViewState\(\)\s*\?\?\s*lastResultContextRef\.current\.viewState,\s*\)/,
  );
});
