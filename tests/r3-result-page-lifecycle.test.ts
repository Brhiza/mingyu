import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { calculate } from '../src/calculate';
import { getModalBusSnapshot } from '../src/app/modal-bus';
import { getTransientFortuneTimingMode, setTransientFortuneTimingMode } from '../src/router-model/fortune-timing-provider';
import { WEB_AI_STORAGE_KEYS } from '../src/web-ai';
import { loadGlobalRules } from '../src/web-settings';
import { createResultBoard } from '../src/v2-ui/result-page/board';
import { buildResultPageInputKey } from '../src/v2-ui/result-page/calculation';
import { createResultController } from '../src/v2-ui/result-page/controller';
import { createResultPrompt, buildResultPageRepromptRequest } from '../src/v2-ui/result-page/prompt';
import { createPromptShare } from '../src/v2-ui/result-page/prompt-share';
import {
  buildPromptFollowUps, buildRepromptOptions, estimatePromptTokens, formatPromptForTier,
  resolveResultQuestion, transformResultPrompt,
} from '../src/v2-ui/result-page/prompt-transform';
import { createResultState, type ResultPageOptions } from '../src/v2-ui/result-page/state';
import { DEFAULT_SUPPLEMENTARY_VALUES } from '../src/v2-ui/supplementary-info';

class ElementStub extends EventTarget {
  className = '';
  children: ElementStub[] = [];
  parentElement: ElementStub | null = null;
  hidden = false;
  disabled = false;
  value = '';
  style = {};
  private text = '';
  private attributes = new Map<string, string>();
  private classes() { return this.className.split(/\s+/).filter(Boolean); }
  classList = {
    contains: (name: string) => this.classes().includes(name),
    add: (...names: string[]) => { this.className = [...new Set([...this.classes(), ...names])].join(' '); },
    remove: (...names: string[]) => { this.className = this.classes().filter((name) => !names.includes(name)).join(' '); },
    toggle: (name: string, force = !this.classList.contains(name)) => {
      if (force) this.classList.add(name);
      else this.classList.remove(name);
      return force;
    },
  };

  constructor(readonly tag: string) { super(); }
  get childElementCount() { return this.children.length; }
  get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value: string) {
    this.replaceChildren();
    this.text = value;
  }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
  }
  appendChild(child: ElementStub) {
    child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...children: ElementStub[]) { children.forEach((child) => this.appendChild(child)); }
  prepend(child: ElementStub) {
    this.appendChild(child);
    this.children.unshift(this.children.pop()!);
  }
  replaceChildren(...children: ElementStub[]) {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.text = '';
    this.append(...children);
  }
  contains(element: ElementStub): boolean {
    return this === element || this.children.some((child) => child.contains(element));
  }
  matches(selector: string) {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (selector.startsWith('[')) return this.attributes.has(selector.slice(1, -1));
    return this.tag === selector;
  }
  closest(selector: string): ElementStub | null {
    return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null;
  }
  querySelectorAll(selector: string): ElementStub[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

function setGlobal(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function installDom(t: TestContext, { aiEnabled = false, writeText = async (_text: string) => {} } = {}) {
  class ObserverStub {
    target?: ElementStub;
    disconnected = false;
    constructor(readonly notify: () => void) { observers.push(this); }
    observe(target: ElementStub) { this.target = target; }
    disconnect() { this.disconnected = true; }
  }
  const observers: ObserverStub[] = [];
  const storage = new Map([[WEB_AI_STORAGE_KEYS.enabled, String(aiEnabled)]]);
  const localStorage = { getItem: (key: string) => storage.get(key) ?? null };
  const main = new ElementStub('main');
  main.className = 'workspace-main';
  const container = main.appendChild(new ElementStub('div'));
  setGlobal(t, 'document', {
    createElement: (tag: string) => new ElementStub(tag),
    createElementNS: (_namespace: string, tag: string) => new ElementStub(tag),
  });
  setGlobal(t, 'window', Object.assign(new EventTarget(), {
    localStorage,
    innerWidth: 390,
    scrollTo() {},
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  }));
  setGlobal(t, 'navigator', { clipboard: { writeText } });
  setGlobal(t, 'MutationObserver', ObserverStub);
  const options: ResultPageOptions = { container: container as unknown as HTMLElement, sharedAiPane: null, onBackToForm() {} };
  return { main, container, options, observers };
}

function createPromptFixture(t: TestContext, settings?: Parameters<typeof installDom>[1]) {
  const { options } = installDom(t, settings);
  const state = createResultState(() => '');
  state.currentCtx = { mode: 'divination', activeMethod: 'liuyao' };
  let reloads = 0;
  const reload = async () => {
    reloads++;
    const ctx = state.currentCtx;
    if (ctx) {
      state.latestPayload = {
        ...state.latestPayload,
        question: state.buildComposedQuestion(ctx.activeMethod),
      };
    }
  };
  const board = createResultBoard(options, state, reload);
  const prompt = createResultPrompt(options, state, board, reload);
  t.after(() => {
    state.disposed = true;
    state.lifetime.abort();
    prompt.cancelPendingWork();
  });
  return { state, prompt, options, get reloads() { return reloads; } };
}

test('result controller clears the transient fortune timing mode on transition and disposal', (t) => {
  const { options } = installDom(t);
  const controller = createResultController(options, () => '');
  t.after(() => controller.dispose());
  t.after(() => setTransientFortuneTimingMode(undefined));

  setTransientFortuneTimingMode('natal');
  controller.prepareForTransition();
  assert.equal(getTransientFortuneTimingMode(), undefined);

  setTransientFortuneTimingMode('days');
  controller.prepareForTransition('divination', 'liuyao');
  assert.equal(getTransientFortuneTimingMode(), undefined);

  setTransientFortuneTimingMode('months');
  controller.dispose();
  assert.equal(getTransientFortuneTimingMode(), undefined);
});

test('result cache keys partition fortune charts by the selected timing mode', () => {
  const guidance = loadGlobalRules().prompt;
  const state = createResultState(() => '');
  const payload = { question: '未来如何', birth: { year: 1990 } };
  state.selectedTimingMode = 'auto';
  const automatic = buildResultPageInputKey('bazi', payload, guidance, state);
  const otherMethod = buildResultPageInputKey('liuyao', payload, guidance, state);

  state.selectedTimingMode = 'natal';
  const natal = buildResultPageInputKey('bazi', payload, guidance, state);
  assert.notEqual(natal, automatic);
  assert.equal(buildResultPageInputKey('liuyao', payload, guidance, state), otherMethod);

  state.selectedTimingMode = 'auto';
  assert.equal(buildResultPageInputKey('bazi', payload, guidance, state), automatic);
});

test('prompt transformations estimate tokens, filter tiers, and preserve explicit questions', () => {
  assert.equal(estimatePromptTokens(''), 0);
  assert.equal(estimatePromptTokens('字'.repeat(100)), 70);
  assert.equal(estimatePromptTokens('a'.repeat(100)), 30);

  const raw = '【盘面】\n盘面事实\n\n【岁运神煞】\n次要推导\n\n【典籍参考】\n典籍正文\n\n【问题】\n我的问题';
  const brief = formatPromptForTier(raw, 'brief', '');
  assert.match(brief, /盘面事实/);
  assert.doesNotMatch(brief, /次要推导|典籍正文|我的问题/);
  const standard = formatPromptForTier(raw, 'standard', '我的问题');
  assert.match(standard, /次要推导/);
  assert.match(standard, /我的问题/);
  assert.doesNotMatch(standard, /典籍正文/);
  assert.match(formatPromptForTier(raw, 'deep', '我的问题'), /典籍正文/);

  assert.equal(resolveResultQuestion('liuyao', { question: '原问题' }, ' 新问题 ', null), '新问题');
  assert.equal(resolveResultQuestion('liuyao', { question: '未指定具体问题' }, '',
    { mode: 'divination', activeMethod: 'liuyao', question: '上下文问题' }), '上下文问题');
});

test('prompt transformations inject a framework once and construct reprompt options and follow-ups', () => {
  const state = { currentCtx: null, questionDraft: '我适合什么职业方向？', promptDensityTier: 'standard' as const };
  const raw = '【盘面】\n盘面事实';
  const framed = transformResultPrompt(raw, 'bazi', state);
  assert.match(framed, /【指定解读框架：/);
  assert.equal(transformResultPrompt(framed, 'bazi', state).match(/【指定解读框架：/g)?.length, 1);
  assert.doesNotMatch(transformResultPrompt(raw, 'bazi', { ...state, promptDensityTier: 'brief' }), /【指定解读框架：/);

  const promptOptions = buildRepromptOptions('liuyao', '工作跳槽是否顺利？', DEFAULT_SUPPLEMENTARY_VALUES, true, { custom: 1 });
  assert.deepEqual(promptOptions, { custom: 1, includeClassics: true, liuyaoTemplate: 'shiye' });
  const timeBasis = { source: 'original' };
  const currentTime = '2026-06-01T00:00:00.000Z';
  const latestResult = { data: {}, timeBasis, promptOptions: { includeClassics: false } };
  const latestPayload = { outputLanguage: 'en' };
  assert.deepEqual(buildResultPageRepromptRequest('liuyao', '新问题', currentTime, { latestPayload, latestResult }, promptOptions), {
    method: 'liuyao', question: '新问题', result: {
      method: 'liuyao', currentTime, ...latestResult, outputLanguage: undefined,
    },
    outputLanguage: 'en', prompt: promptOptions,
  });
  const suggestions = buildPromptFollowUps('liuyao', latestResult, 'general', 2026);
  assert.equal(suggestions.length, 3);
  assert.deepEqual(Object.keys(suggestions[0]!), ['label', 'question', 'reason']);
  assert.deepEqual(buildPromptFollowUps('liuyao', null, 'general', 2026), []);
});

test('failed copy restores both labels after the timeout and cancels outstanding feedback', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const attempts: string[] = [];
  installDom(t, { writeText: async (text) => {
    attempts.push(text);
    throw new Error('Clipboard is unavailable');
  } });
  const state = createResultState(() => '');
  t.after(() => state.lifetime.abort());
  state.latestResult = { prompt: { text: '提示词' } };
  const share = createPromptShare(state);

  share.deliveryCopyBtn.dispatchEvent(new Event('click'));
  await Promise.resolve();
  assert.match(share.deliveryCopyBtn.textContent!, /请展开原文复制/);
  t.mock.timers.tick(1999);
  assert.match(share.deliveryCopyBtn.textContent!, /请展开原文复制/);
  t.mock.timers.tick(1);
  assert.match(share.deliveryCopyBtn.textContent!, /复制提示词/);

  share.dockCopyBtn.dispatchEvent(new Event('click'));
  await Promise.resolve();
  assert.match(share.dockCopyBtn.textContent!, /请展开原文复制/);
  share.cancelFeedback();
  assert.match(share.dockCopyBtn.textContent!, /复制提示词/);
  const label = share.dockCopyBtn.querySelector('span')!;
  label.textContent = '下一次反馈';
  t.mock.timers.tick(2000);
  assert.equal(label.textContent, '下一次反馈');
  assert.deepEqual(attempts, ['提示词', '提示词']);
});

test('cancelPendingWork clears queued question and copy feedback and closes its inspiration session', async (t) => {
  const fixture = createPromptFixture(t, { writeText: async () => { throw new Error('Clipboard is unavailable'); } });
  const { state, prompt } = fixture;
  prompt.questionTextarea.value = '取消的待应用问题';
  prompt.questionTextarea.dispatchEvent(new Event('input'));
  prompt.questionTextarea.dispatchEvent(new Event('blur'));
  prompt.questionComposerBox.querySelector<HTMLButtonElement>('.workspace-prompt-inspiration-btn')!.dispatchEvent(new Event('click'));
  const modal = getModalBusSnapshot().inspiration;
  assert.ok(modal);

  state.latestResult = { prompt: { text: '新盘面' } };
  prompt.deliveryCopyBtn.dispatchEvent(new Event('click'));
  await Promise.resolve();
  assert.match(prompt.deliveryCopyBtn.textContent!, /请展开原文复制/);
  prompt.cancelPendingWork();
  assert.match(prompt.deliveryCopyBtn.textContent!, /复制提示词/);
  assert.equal(getModalBusSnapshot().inspiration, null);
  modal.onSelect('过期弹窗问题');
  await prompt.syncPendingQuestionAfterResult();
  assert.equal(state.questionDraft, '取消的待应用问题');
  assert.equal(state.lastAppliedQuestion, '');
  assert.equal(fixture.reloads, 0);

  // The next question typed during calculation still applies when its result arrives.
  state.latestResult = null;
  prompt.questionTextarea.value = '新的待应用问题';
  prompt.questionTextarea.dispatchEvent(new Event('input'));
  prompt.questionTextarea.dispatchEvent(new Event('blur'));
  state.latestResult = { prompt: { text: '另一盘面' } };
  await prompt.syncPendingQuestionAfterResult();
  assert.equal(state.lastAppliedQuestion, '新的待应用问题');
  assert.equal(fixture.reloads, 1);
});

test('regenerating a question refreshes follow-ups and re-enables every share action', { timeout: 5000 }, async (t) => {
  const { state, prompt, options } = createPromptFixture(t, { aiEnabled: true });
  const payload = {
    question: '原问题', liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] }, currentTime: '2026-06-01T00:00:00.000Z',
  };
  const result = await calculate('liuyao', payload);
  prompt.syncResultPromptDisplay('liuyao', payload, result);
  state.latestFollowUps = [{ label: '旧追问', question: '旧追问' }];
  prompt.clearResultPreview();
  const buttons = [prompt.deliveryCopyBtn, prompt.dockCopyBtn, ...prompt.externalShareBar.querySelectorAll('button')];
  assert.ok(buttons.length > 2);
  assert.ok(buttons.every((button) => button.disabled));

  const updated = new Promise<Parameters<NonNullable<ResultPageOptions['onActiveResultChange']>>[2]>((resolve) => {
    options.onActiveResultChange = (_method, _payload, next) => resolve(next);
  });
  prompt.questionTextarea.value = '工作跳槽是否顺利？';
  prompt.questionTextarea.dispatchEvent(new Event('input'));
  prompt.questionTextarea.dispatchEvent(new Event('blur'));
  const next = await updated;
  assert.match(next.prompt?.text ?? '', /工作跳槽是否顺利/);
  assert.equal(next.followUps?.length, 3);
  assert.ok(next.followUps?.every(({ label }) => label !== '旧追问'));
  assert.ok(buttons.every((button) => !button.disabled));

  prompt.syncResultPromptDisplay('liuyao', {}, { prompt: { text: '  ' } });
  assert.ok(buttons.every((button) => button.disabled));
});

test('layout disposal clears workspace classes after detachment and disconnects the visibility observer', (t) => {
  const { main, container, options, observers } = installDom(t, { aiEnabled: true });
  const controller = createResultController(options, () => '');
  t.after(() => controller.dispose());
  const classes = ['is-result-assistant', 'is-result-ai-stage', 'has-mobile-dock'];
  const visibilityObserver = observers.find(({ target }) => target === container);
  assert.ok(visibilityObserver);

  controller.setMobileAssistantOpen(true);
  assert.ok(classes.every((name) => main.classList.contains(name)));
  container.hidden = true;
  visibilityObserver.notify();
  assert.ok(classes.every((name) => !main.classList.contains(name)));
  container.hidden = false;
  visibilityObserver.notify();
  assert.ok(classes.every((name) => main.classList.contains(name)));

  container.remove();
  controller.dispose();
  assert.ok(classes.every((name) => !main.classList.contains(name)));
  assert.ok(main.classList.contains('workspace-main'));
  assert.ok(visibilityObserver.disconnected);
  main.appendChild(container);
  visibilityObserver.notify();
  assert.ok(classes.every((name) => !main.classList.contains(name)));
});
