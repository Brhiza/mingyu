import assert from 'node:assert/strict';

import test from 'node:test';
import { syncShichenReverseSelfState } from '../../src/app/hooks/useWorkspaceExecution';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { createDefaultPersonalCase } from '../../src/web/workspace/cases-store';

class MiniDomElement extends EventTarget {
  className = '';
  hidden = false;
  disabled = false;
  innerHTML = '';
  textContent = '';
  value = '';
  type = '';
  children: MiniDomElement[] = [];
  parentElement?: MiniDomElement;
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style = {
    cssText: '',
    setProperty() {},
    removeProperty() {},
  };
  readonly classList = {
    contains: (name: string) => this.className.split(/\s+/).includes(name),
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.add(name);
      this.className = [...set].join(' ');
    },
    remove: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.delete(name);
      this.className = [...set].join(' ');
    },
    toggle: (name: string, present?: boolean) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      const next = present ?? !set.has(name);
      if (next) set.add(name);
      else set.delete(name);
      this.className = [...set].join(' ');
      return next;
    },
  };
  constructor(readonly tagName: string) {
    super();
  }
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] ?? null; }
  get firstChild() { return this.firstElementChild; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  appendChild(child: MiniDomElement | string) {
    if (typeof child === 'string') return child;
    if (child.parentElement) child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...nodes: Array<MiniDomElement | string>) {
    for (const n of nodes) this.appendChild(n);
  }
  replaceChildren(...nodes: Array<MiniDomElement | string>) {
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = undefined;
  }
  querySelectorAll(selector: string): MiniDomElement[] {
    const out: MiniDomElement[] = [];
    const visit = (node: MiniDomElement) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
  querySelector(selector: string): MiniDomElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function matchesSelector(el: MiniDomElement, selector: string): boolean {
  const parts = selector.split(',').map((s) => s.trim());
  return parts.some((part) => {
    const attrMatch = /^([^[]*)\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/.exec(part);
    if (attrMatch) {
      const [, base, attr, val] = attrMatch;
      if (el.getAttribute(attr) !== val) return false;
      if (!base) return true;
      return base.startsWith('.') ? el.classList.contains(base.slice(1)) : el.tagName === base;
    }
    if (part.startsWith('.')) return el.classList.contains(part.slice(1));
    return el.tagName === part;
  });
}

test('印占/人类图/宿曜/玛雅拒绝 unknown 字符串与确切时分秒混用，保留纯 unknown 用法', () => {
  for (const method of ['vedic', 'human-design', 'suyao', 'maya'] as const) {
    const birthKey = method === 'suyao' || method === 'maya' ? 'person1' : 'birth';
    for (const clock of ['unknown', '未知', ' UNKNOWN ', { kind: 'unknown' }] as const) {
      for (const extraTime of [{ hour: 10, minute: 30 }, { minute: 0 }, { second: 15 }]) {
        assert.throws(
          () => normalizeAgentToolInput(method, { [birthKey]: { year: 1995, month: 3, day: 15, ...extraTime, clock } }),
          /未知时间/,
          `${method} 应拒绝 ${JSON.stringify(clock)} 与 ${JSON.stringify(extraTime)} 混用`,
        );
      }
    }

    const valid = normalizeAgentToolInput(method, {
      [birthKey]: { year: 1995, month: 3, day: 15, clock: 'unknown' },
    })[birthKey] as Record<string, unknown>;
    assert.equal(valid.hour, undefined);
    assert.equal(valid.minute, undefined);
    assert.equal(valid.second, undefined);
  }

  assert.throws(
    () => normalizeAgentToolInput('astrolabe', { birth: { year: 1995, month: 3, day: 15, clock: 'unknown' } }),
    /未知时间/,
  );
});

test('逆推时辰写盘失败并选择“回填时辰”时通过内存态将选中时辰带回排盘表单', () => {
  const basePerson = createDefaultPersonalCase({ id: 'case-1', name: '甲', timeIndex: 'unknown' });
  const patchedDraft = { ...basePerson, id: 'temporary', isTemporary: true, timeIndex: 5 };

  let ephemeralSeed: typeof basePerson | null = null;
  let revision = 0;
  let compatEditSelf: typeof basePerson | undefined;

  syncShichenReverseSelfState(
    { person: patchedDraft, persisted: false },
    {
      isCompatibilityMode: false,
      setEphemeralSelfSeed: (person) => { ephemeralSeed = person; },
      setStoreRevision: (updater) => { revision = typeof updater === 'function' ? updater(revision) : updater; },
      setCompatibilityEditSelf: (person) => { compatEditSelf = person; },
    },
  );
  assert.equal(ephemeralSeed?.timeIndex, 5);
  assert.equal(ephemeralSeed?.isTemporary, true);
  assert.equal(revision, 0);
  assert.equal(compatEditSelf, undefined);

  syncShichenReverseSelfState(
    { person: patchedDraft, persisted: false },
    {
      isCompatibilityMode: true,
      setEphemeralSelfSeed: (person) => { ephemeralSeed = person; },
      setStoreRevision: (updater) => { revision = typeof updater === 'function' ? updater(revision) : updater; },
      setCompatibilityEditSelf: (person) => { compatEditSelf = person; },
    },
  );
  assert.equal(compatEditSelf?.timeIndex, 5);

  const persistedCase = { ...basePerson, timeIndex: 5 };
  syncShichenReverseSelfState(
    { person: persistedCase, persisted: true },
    {
      isCompatibilityMode: false,
      setEphemeralSelfSeed: (person) => { ephemeralSeed = person; },
      setStoreRevision: (updater) => { revision = typeof updater === 'function' ? updater(revision) : updater; },
      setCompatibilityEditSelf: (person) => { compatEditSelf = person; },
    },
  );
  assert.equal(ephemeralSeed, null);
  assert.equal(revision, 1);
});
