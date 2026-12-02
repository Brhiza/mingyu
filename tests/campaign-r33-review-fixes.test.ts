import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { syncShichenReverseSelfState } from '../src/app/hooks/useWorkspaceExecution';
import { normalizeAgentToolInput } from '../src/tool-input-normalizer';
import { createDefaultPersonalCase } from '../src/v2-ui/cases-store';
import type { MultiCompatData } from '../src/v2-ui/multi-compat';
import { createResultCalculation } from '../src/v2-ui/result-page/calculation';
import { createResultState } from '../src/v2-ui/result-page/state';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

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

test('R33-1: 合盘总览切换体系或重试重算期间立即清空旧结果并禁用提示词分享，同时保留当前面板骨架', async (t) => {
  const cssHook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => cssHook.deregister());

  const timers: Array<{ id: number; fn: () => void }> = [];
  let nextTimerId = 1;
  setGlobal(t, 'window', {
    setTimeout(fn: () => void) {
      const id = nextTimerId++;
      timers.push({ id, fn });
      return id;
    },
    clearTimeout(id: number) {
      const idx = timers.findIndex((item) => item.id === id);
      if (idx >= 0) timers.splice(idx, 1);
    },
  });
  setGlobal(t, 'HTMLButtonElement', MiniDomElement);
  setGlobal(t, 'document', {
    createElement: (tag: string) => new MiniDomElement(tag),
    createTextNode: (text: string) => Object.assign(new MiniDomElement('#text'), { textContent: text }),
    querySelector: () => null,
    head: { append: () => {} },
  });

  const host = new MiniDomElement('div');
  const boardContainer = new MiniDomElement('div');
  const loadingBanner = new MiniDomElement('div');
  let clearedCount = 0;
  let invalidatedCount = 0;
  let clearedBoardCount = 0;
  const originalClear = boardContainer.replaceChildren.bind(boardContainer);
  boardContainer.replaceChildren = (...nodes: Array<MiniDomElement | string>) => {
    if (nodes.length === 0) clearedBoardCount += 1;
    originalClear(...nodes);
  };

  const state = createResultState();
  const person = createDefaultPersonalCase({ id: 'p1', name: '甲', year: '1992', month: '5', day: '1', hour: '10', minute: '0' });
  const partner = createDefaultPersonalCase({ id: 'p2', name: '乙', year: '1993', month: '8', day: '12', hour: '14', minute: '0' });
  state.currentCtx = { mode: 'compatibility', activeMethod: 'compatibility', person, partner };
  state.selectedCompatSystems = ['bazi-synastry', 'ziwei-synastry'];
  const buildComposedQuestion = (method: string) => `问题-${method}-${state.selectedCompatSystems.join(',')}`;
  state.buildComposedQuestion = buildComposedQuestion;

  const calculation = createResultCalculation(
    {
      container: host as unknown as HTMLElement,
      sharedAiPane: null,
      onBackToForm() {},
      onResultInvalidated() { invalidatedCount += 1; },
    },
    state,
    {
      boardContainer: boardContainer as unknown as HTMLElement,
      loadingBanner: loadingBanner as unknown as HTMLElement,
      syncInteractiveControlsBar() {},
      applyChartViewMode() {},
      showLoadingSkeleton() {},
      showLoadingError() {},
      resetReport() {},
      attachReportModalTrigger() {},
      renderHecanConfigPanel() {},
      renderBoardAndReport: async () => true,
    } as unknown as Parameters<typeof createResultCalculation>[2],
    {
      clearResultPreview() { clearedCount += 1; },
      syncResultPromptDisplay(method, payload, result) {
        state.latestPayload = payload;
        state.latestRawPromptText = result.prompt?.text ?? '';
        state.latestResult = result;
        return result;
      },
      syncGuideState() {},
      syncContextExtractBar() {},
    } as unknown as Parameters<typeof createResultCalculation>[3],
    { syncLayoutAndMode() {} } as unknown as Parameters<typeof createResultCalculation>[4],
    { renderTabsBar() {} } as unknown as Parameters<typeof createResultCalculation>[5],
  );

  const overviewData: MultiCompatData = {
    kind: 'multi-compat',
    person1Name: '甲',
    person2Name: '乙',
    relationship: 'general',
    relationshipLabel: '综合合盘',
    selectedSystems: ['bazi-synastry', 'ziwei-synastry'],
    cards: [
      { id: 'bazi-synastry', label: '八字合盘', headline: '八字合盘摘要', highlights: ['甲乙合'], scoreLabel: '良' },
      { id: 'ziwei-synastry', label: '紫微合盘', headline: '紫微合盘摘要', highlights: ['夫妻宫吉'], scoreLabel: '吉' },
    ],
    errors: [],
    computedResults: {},
  };

  await calculation.renderCompatOverview(
    'compatibility',
    { question: '初始合盘问题', selectedSystems: ['bazi-synastry', 'ziwei-synastry'] },
    { data: overviewData, prompt: { text: '旧合盘提示词：含八字与紫微' } },
    state.computeToken,
  );

  assert.equal(state.latestResult?.prompt?.text, '旧合盘提示词：含八字与紫微');
  assert.ok(boardContainer.children.length > 0);
  const invalidatedBeforeToggle = invalidatedCount;
  const clearedBeforeToggle = clearedCount;
  const boardClearedBeforeToggle = clearedBoardCount;

  const ziweiPill = boardContainer.children[0]?.children[1]?.children[1];
  assert.ok(ziweiPill);
  ziweiPill.dispatchEvent(new Event('click', { bubbles: true }));

  assert.equal(state.latestResult, null);
  assert.equal(state.latestRawPromptText, '');
  assert.deepEqual(state.latestPayload, {});
  assert.equal(clearedCount, clearedBeforeToggle + 1);
  assert.equal(invalidatedCount, invalidatedBeforeToggle + 1);
  assert.equal(boardContainer.getAttribute('aria-busy'), 'true');
  assert.equal(loadingBanner.hidden, false);
  assert.equal(loadingBanner.textContent, '计算中…');
  assert.ok(boardContainer.children.length > 0, '保留当前合盘总览面板不闪烁清空');
  assert.equal(clearedBoardCount, boardClearedBeforeToggle, '切换体系重算期间不得清空已保留的视觉面板');
});

test('R33-2: 印占/人类图/宿曜/玛雅拒绝 unknown 字符串与确切时分秒混用，保留纯 unknown 用法', () => {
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

test('R33-3: 逆推时辰写盘失败并选择“回填时辰”时通过内存态将选中时辰带回排盘表单', () => {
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
