import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { generateOpenApiDocument } from '../scripts/generate-openapi';
import { methodExamples } from '../scripts/method-examples.mjs';
import { calculate } from '../src/core';
import { methodIds } from '../src/schema';
import { astrolabeSynastryIndependent } from '../src/systems/astrolabe-synastry';
import { renderBaziBoard } from '../src/web-boards/bazi-board';
import { destroyBoardModal } from '../src/web-boards/dom';
import { renderVisualBoard } from '../src/web-boards/index';
import { createMobileDetailSheet, formatCandidateClock } from '../src/web-boards/shared';
import { renderZiweiBoard } from '../src/web-boards/ziwei-board';

class ElementStub extends EventTarget {
  children: ElementStub[] = [];
  parentElement: ElementStub | null = null;
  className = '';
  inert = false;
  readonly attributes = new Map<string, string>();
  readonly dataset = {};
  readonly style = { setProperty() {} };
  readonly classList = {
    contains: (name: string) => this.classes.includes(name),
    add: (...names: string[]) => { this.className = [...new Set([...this.classes, ...names])].join(' '); },
    remove: (...names: string[]) => { this.className = this.classes.filter((name) => !names.includes(name)).join(' '); },
    toggle: (name: string, enabled: boolean) => enabled ? this.classList.add(name) : this.classList.remove(name),
  };

  constructor(readonly tag: string, private text = '') { super(); }
  private get classes() { return (this.attributes.get('class') ?? this.className).split(/\s+/).filter(Boolean); }
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0]; }
  get isConnected(): boolean { return this.tag === 'body' || Boolean(this.parentElement?.isConnected); }
  get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value: string) { this.replaceChildren(); this.text = value; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  focus() {}
  click() { this.dispatchEvent(new Event('click')); }
  contains(node: ElementStub): boolean {
    return this === node || this.children.some((child) => child.contains(node));
  }
  append(...nodes: (ElementStub | string)[]) {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new ElementStub('#text', node) : node;
      child.remove();
      child.parentElement = this;
      this.children.push(child);
      if (child.tag === 'link') queueMicrotask(() => child.dispatchEvent(new Event('load')));
    }
  }
  replaceChildren(...nodes: ElementStub[]) {
    for (const child of [...this.children]) child.remove();
    this.text = '';
    this.append(...nodes);
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
  }
  querySelectorAll(selector: string): ElementStub[] {
    return this.children.flatMap((child) => {
      const matches = selector.startsWith('.') ? child.classes.includes(selector.slice(1)) : child.tag === selector;
      return [...(matches ? [child] : []), ...child.querySelectorAll(selector)];
    });
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

const asElement = (node: ElementStub) => node as unknown as HTMLElement;

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function installDom(t: TestContext) {
  const body = new ElementStub('body');
  const head = new ElementStub('head');
  const document = Object.assign(new EventTarget(), {
    activeElement: body, body, head,
    createElement: (tag: string) => new ElementStub(tag),
    createElementNS: (_namespace: string, tag: string) => new ElementStub(tag),
    createTextNode: (text: string) => new ElementStub('#text', text),
    querySelector: () => null,
  });
  setGlobal(t, 'document', document);
  setGlobal(t, 'HTMLElement', ElementStub);
  setGlobal(t, 'requestAnimationFrame', () => 1);
  return body;
}

test('合盘各衍生盘的真实引擎相位同时进入连线和列表，并显示各自宫制', async (t) => {
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      return specifier.endsWith('.css?url')
        ? { url: 'data:text/javascript,export default "/test-board.css"', shortCircuit: true }
        : nextResolve(specifier, context);
    },
  });
  t.after(() => hook.deregister());
  const body = installDom(t);
  const host = new ElementStub('div');
  body.append(host);
  const result = await astrolabeSynastryIndependent({
    ...methodExamples['astrolabe-synastry'], options: { houseSystem: 'whole_sign' },
  });
  const { composite, davison, marks } = result.data;
  assert.ok(composite && davison && marks);
  assert.equal(composite.houseSystem, 'equal');
  const views: Array<[string, string, typeof davison.tightAspects]> = [
    ['组合中点盘', '等宫制', composite.aspects],
    ['时空盘 (Davison)', '整宫制', davison.tightAspects],
    ['命主一对命主二马盘', '整宫制', marks.person1ToPerson2.tightAspects],
    ['命主二对命主一马盘', '整宫制', marks.person2ToPerson1.tightAspects],
  ];
  for (const legacy of [false, true]) {
    const payload = legacy ? structuredClone(result) : result;
    if (legacy) {
      Reflect.deleteProperty(payload.data.composite!, 'houseSystem');
      for (const chart of [payload.data.davison!, payload.data.marks!.person1ToPerson2, payload.data.marks!.person2ToPerson1]) {
        for (const aspect of chart.tightAspects) Reflect.deleteProperty(aspect, 'type');
      }
    }
    assert.equal(await renderVisualBoard(asElement(host), 'astrolabe-synastry', payload), true);
    for (const [label, houseLabel, aspects] of views) {
      const tab = host.querySelectorAll('button').find((button) => button.textContent === label);
      assert.ok(tab, label);
      tab.click();
      assert.ok(aspects.length > 0, label);
      assert.ok(host.querySelectorAll('.board-chip').some((chip) => chip.textContent === houseLabel), label);
      const lines = host.querySelectorAll('.astrolabe-aspect-line');
      assert.equal(lines.length, Math.min(16, aspects.length), label);
      const expectedTense = aspects.slice(0, 16).filter(({ type }) => type === 'square' || type === 'opposition').length;
      assert.equal(lines.filter((line) => line.classList.contains('is-tense')).length, expectedTense, label);
      const rows = host.querySelectorAll('.astro-aspect-pair');
      assert.deepEqual(rows.map((row) => row.textContent), aspects.slice(0, 16)
        .map((aspect) => `${aspect.point1Name} · ${aspect.label} · ${aspect.point2Name}`), label);
      assert.ok(host.querySelectorAll('.astro-extra-title')
        .some((title) => title.textContent === `主要相位表（共 ${aspects.length} 条）`), label);
    }
  }
});

test('八字与紫微候选显示民用时刻、UTC+0 和无效时间占位', async (t) => {
  const body = installDom(t);
  const host = new ElementStub('div');
  body.append(host);
  const birth = { year: 1990, month: 1, day: 15, clock: { kind: 'shichen', index: 4 }, timeZoneId: 'Europe/London' };
  const [bazi, ziwei] = await Promise.all([
    calculate('bazi', { ...methodExamples.bazi, birth, referenceTime: undefined }),
    calculate('ziwei', { ...methodExamples.ziwei, birth }),
  ]);
  const baziData = bazi.data as { unknown: { segments: Record<string, unknown>[] } };
  const ziweiData = ziwei.data as { unknown: { candidates: Record<string, unknown>[] } };
  for (const [render, data, entries] of [
    [renderBaziBoard, baziData, baziData.unknown.segments],
    [renderZiweiBoard, ziweiData, ziweiData.unknown.candidates],
  ] as const) {
    const segment = entries[0]!;
    assert.equal(segment.timezone, 0);
    assert.equal(render(asElement(host), data), true);
    assert.equal(host.querySelector('.board-subtitle')?.textContent, '07:00–09:00');

    entries.push({ ...segment, timezone: 5.75, localStart: undefined });
    assert.equal(render(asElement(host), data), true);
    const tabs = host.querySelectorAll('.wb-tab');
    assert.match(tabs[0]!.textContent, /^07:00 /);
    assert.match(tabs[1]!.textContent, /^12:45 /);
    tabs[1]!.click();
    assert.equal(host.querySelector('.board-subtitle')?.textContent, '12:45–14:45');
    entries.pop();

    const localStart = segment.localStart;
    segment.startTimestamp = Date.UTC(1990, 0, 15, 6);
    assert.equal(render(asElement(host), data), true);
    assert.equal(host.querySelector('.board-subtitle')?.textContent, '07:00–09:00');
    delete segment.localStart;
    assert.equal(render(asElement(host), data), true);
    assert.equal(host.querySelector('.board-subtitle')?.textContent, '06:00–09:00');
    segment.localStart = { ...localStart as object, hour: 99 };
    segment.startTimestamp = NaN;
    delete segment.endTimestamp;
    assert.equal(render(asElement(host), data), true);
    assert.equal(host.querySelector('.board-subtitle')?.textContent, '—–—');
    assert.doesNotMatch(host.textContent, /NaN:NaN/);
  }
  const utc = Date.UTC(1990, 0, 15, 7);
  assert.equal(formatCandidateClock(utc, -3.5), '03:30');
  assert.equal(formatCandidateClock(utc, 5.75), '12:45');
  assert.equal(formatCandidateClock(utc, Infinity), '15:00');
  assert.equal(formatCandidateClock(1e30, 0), '—');
});

test('详情抽屉在 900px 关闭，且每个关闭路径释放背景和查询监听', (t) => {
  const body = installDom(t);
  const background = new ElementStub('main');
  const alreadyInert = new ElementStub('aside');
  alreadyInert.inert = true;
  const host = new ElementStub('div');
  body.append(background, alreadyInert, host);
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const media = {
    matches: false,
    addEventListener(type: string, handler: (event: { matches: boolean }) => void) {
      assert.equal(type, 'change');
      listeners.add(handler);
    },
    removeEventListener(type: string, handler: (event: { matches: boolean }) => void) {
      assert.equal(type, 'change');
      listeners.delete(handler);
    },
  };
  setGlobal(t, 'window', { matchMedia(query: string) {
    assert.equal(query, '(max-width: 899px)');
    return media;
  } });
  const sheet = createMobileDetailSheet(asElement(new ElementStub('div')));
  host.append(sheet.element as unknown as ElementStub);
  const panel = host.querySelector('.wb-detail-sheet-panel')!;
  sheet.open();
  assert.equal(background.inert, false);
  assert.equal(listeners.size, 0);

  for (const close of [
    () => {
      media.matches = false;
      for (const handleChange of listeners) handleChange({ matches: false });
    },
    () => host.querySelector('.wb-detail-close')!.click(),
    () => destroyBoardModal(asElement(host)),
  ]) {
    media.matches = true;
    sheet.open();
    sheet.open();
    assert.equal(background.inert, true);
    assert.equal(panel.attributes.get('aria-modal'), 'true');
    assert.equal(listeners.size, 1);
    close();
    assert.equal(background.inert, false);
    assert.equal(alreadyInert.inert, true);
    assert.equal(panel.attributes.has('aria-modal'), false);
    assert.equal(host.querySelector('.is-open'), null);
    assert.equal(listeners.size, 0);
  }
});

const origin = 'https://mingyu.example';
const openApi = generateOpenApiDocument(origin);
const validator = new AjvJsonSchemaValidator();
function validateSchema(schema: { $ref: string }) {
  const contract = { ...schema, components: openApi.components };
  return validator.getValidator(contract);
}
async function post(path: string, body: unknown) {
  const { default: worker } = await import('../src/worker');
  return worker.fetch(new Request(origin + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } });
}

test('OpenAPI 计算入口按方法验证实际请求体', async () => {
  const schema = openApi.paths['/api/calculate'].post.requestBody.content['application/json'].schema;
  const validate = validateSchema(schema);
  for (const method of methodIds) {
    const result = validate({ method, input: methodExamples[method] });
    assert.equal(result.valid, true, `${method}: ${result.errorMessage}`);
  }
  for (const request of [
    { method: 'bazi', input: {} },
    { method: 'bazi', input: methodExamples.tarot },
    { method: 'tarot', input: methodExamples.bazi },
    { method: 'bazi', input: { ...methodExamples.bazi, birth: { ...methodExamples.bazi.birth, timezone: '0' } } },
  ]) {
    assert.equal(validate(request).valid, false, JSON.stringify(request));
    assert.equal((await post('/api/calculate', request)).status, 400);
  }
});

test('OpenAPI 验证 Worker 返回的 Full、Compact 与 Reprompt 实际 200 响应', async () => {
  const calc = '/api/calculate';
  const prompt = '/api/prompt';
  const responseSchema = (path: typeof calc | typeof prompt) =>
    openApi.paths[path].post.responses['200'].content['application/json'].schema;
  const validateCalc = validateSchema(responseSchema(calc));
  const validatePrompt = validateSchema(responseSchema(prompt));
  const req = { method: 'tarot', input: methodExamples.tarot, outputLanguage: 'en' };
  const [fullResponse, compactResponse] = await Promise.all([
    post(calc, req), post(calc, { ...req, responseMode: 'compact' }),
  ]);
  assert.equal(fullResponse.status, 200);
  assert.equal(compactResponse.status, 200);
  const [full, compact] = await Promise.all([fullResponse.json(), compactResponse.json()]);
  assert.ok(full.data);
  assert.ok(compact.repromptToken);
  for (const body of [full, compact]) {
    const result = validateCalc(body);
    assert.equal(result.valid, true, result.errorMessage);
    assert.equal(validateCalc({ ...body, prompt: {} }).valid, false);
  }
  assert.equal(validateCalc({ ...full, repromptToken: compact.repromptToken }).valid, false);
  assert.equal(validateCalc({ ...compact, repromptToken: '' }).valid, false);
  for (const source of [{ method: req.method, result: full }, { repromptToken: compact.repromptToken }]) {
    const response = await post(prompt, { ...source, question: '请继续解读' });
    assert.equal(response.status, 200);
    const body = await response.json();
    const result = validatePrompt(body);
    assert.equal(result.valid, true, result.errorMessage);
    assert.equal(validatePrompt({ ...body, source: 'invalid' }).valid, false);
    assert.equal(validateCalc(body).valid, false);
  }
});
