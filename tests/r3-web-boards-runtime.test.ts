import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { methodExamples } from '../scripts/method-examples.mjs';
import { calculate } from '../src/core';
import type { Method } from '../src/method-meta';
import { BOARD_REGISTRY, clearVisualBoard, renderVisualBoard } from '../src/web-boards';
import { renderAstrolabeBoard } from '../src/web-boards/astrolabe-board';
import { createBoardDisposer } from '../src/web-boards/disposer';
import { renderFortuneBoard } from '../src/web-boards/fortune-board';
import { renderHexagramBoard } from '../src/web-boards/hexagram-board';
import { renderHoraryBoard } from '../src/web-boards/horary-board';
import { renderLiurenBoard } from '../src/web-boards/liuren-board';
import { renderMayaBoard } from '../src/web-boards/maya-board';
import { renderQimenBoard } from '../src/web-boards/qimen-board';
import { renderQizhengBoard } from '../src/web-boards/qizheng-board';
import { renderRunesBoard } from '../src/web-boards/runes-board';
import { renderAstrolabeSynastryBoard } from '../src/web-boards/synastry-boards';
import { renderTaiyiBoard } from '../src/web-boards/taiyi-board';

// Follow the existing Node EventTarget DOM fixture, with layout available only after attachment.
class DomElement extends EventTarget {
  children: DomElement[] = [];
  parentElement: DomElement | null = null;
  className = '';
  hidden = false;
  disabled = false;
  scrollLeft = 0;
  connectedReads = 0;
  detachedReads = 0;
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style = { setProperty() {} };
  readonly classList = {
    contains: (name: string) => this.classes.includes(name),
    add: (...names: string[]) => { this.className = [...new Set([...this.classes, ...names])].join(' '); },
    remove: (...names: string[]) => { this.className = this.classes.filter((name) => !names.includes(name)).join(' '); },
    toggle: (name: string, enabled = !this.classes.includes(name)) => {
      if (enabled) this.classList.add(name);
      else this.classList.remove(name);
      return enabled;
    },
  };

  constructor(readonly tag: string, private text = '') { super(); }
  private get classes() { return this.className.split(/\s+/).filter(Boolean); }
  get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value: string) { this.replaceChildren(); this.text = value; }
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.filter((child) => child.tag !== '#text').length; }
  get firstChild() { return this.children[0] ?? null; }
  get firstElementChild() { return this.firstChild; }
  get isConnected(): boolean { return this.tag === 'body' || Boolean(this.parentElement?.isConnected); }
  get offsetLeft() { return this.measure(160); }
  get offsetWidth() { return this.measure(40); }
  get clientWidth() { return this.measure(100); }
  getBoundingClientRect() {
    const left = this.tag === 'button' ? 260 - (this.parentElement?.scrollLeft ?? 0) : 100;
    return { left: this.measure(left) };
  }

  private measure(value: number) {
    if (!this.isConnected) {
      this.detachedReads += 1;
      return 0;
    }
    this.connectedReads += 1;
    return value;
  }

  getAttribute(name: string) { return name === 'class' ? this.className : this.attributes.get(name) ?? null; }
  setAttribute(name: string, value: string) {
    if (name === 'class') this.className = value;
    else this.attributes.set(name, value);
  }
  append(...nodes: (DomElement | string)[]) {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new DomElement('#text', node) : node;
      if (child.tag === '#fragment') {
        this.append(...child.children);
        continue;
      }
      if (child.parentElement) {
        const siblings = child.parentElement.children;
        siblings.splice(siblings.indexOf(child), 1);
      }
      child.parentElement = this;
      this.children.push(child);
      if (child.tag === 'link') queueMicrotask(() => child.dispatchEvent(new Event('load')));
    }
  }
  appendChild(node: DomElement) { this.append(node); return node; }
  replaceChildren(...nodes: (DomElement | string)[]) {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.text = '';
    this.append(...nodes);
  }
  contains(node: DomElement): boolean {
    return this === node || this.children.some((child) => child.contains(node));
  }
  click() {
    if (!this.disabled) this.dispatchEvent(new Event('click'));
  }
  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const match = /^([^.[\s]*)([.\w-]*)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(part.trim());
      if (!match) return false;
      const [, tag, classes, attr, value] = match;
      return (!tag || tag === this.tag)
        && (!classes || classes.slice(1).split('.').every((cls) => this.classList.contains(cls)))
        && (!attr || this.getAttribute(attr) === value);
    });
  }
  querySelectorAll(selector: string): DomElement[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

class DomButton extends DomElement {}

function setGlobal(t: TestContext, key: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
}

function installDom(t: TestContext) {
  const body = new DomElement('body');
  const host = new DomElement('main');
  body.append(host);
  setGlobal(t, 'document', {
    body,
    head: new DomElement('head'),
    createElement: (tag: string) => tag === 'button' ? new DomButton(tag) : new DomElement(tag),
    createElementNS: (_namespace: string, tag: string) => new DomElement(tag),
    createTextNode: (text: string) => new DomElement('#text', text),
    createDocumentFragment: () => new DomElement('#fragment'),
    querySelector: (selector: string) => body.querySelector(selector),
  });
  setGlobal(t, 'window', { matchMedia: () => ({ matches: false }), addEventListener() {} });
  setGlobal(t, 'HTMLElement', DomElement);
  setGlobal(t, 'HTMLButtonElement', DomButton);

  const frames = new Map<number, FrameRequestCallback>();
  const canceled: number[] = [];
  let frameId = 0;
  setGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  setGlobal(t, 'cancelAnimationFrame', (id: number) => {
    canceled.push(id);
    frames.delete(id);
  });
  const flushFrames = () => {
    for (const id of [...frames.keys()]) {
      const callback = frames.get(id);
      frames.delete(id);
      callback?.(0);
    }
  };
  return { host, element: host as unknown as HTMLElement, frames, canceled, flushFrames };
}

function query(host: DomElement, selector: string) {
  const node = host.querySelector(selector);
  assert.ok(node, `Expected ${selector}`);
  return node;
}

function keydown(node: DomElement, key: string) {
  const event = Object.assign(new Event('keydown', { cancelable: true }), { key });
  node.dispatchEvent(event);
  return event.defaultPrevented;
}

function example(method: Method) {
  const input = methodExamples[method];
  return calculate(method, method === 'maya' ? input : { divinationTime: '2026-06-15T04:00:00Z', ...input });
}

const zodiacSigns = ['白羊', '金牛', '双子', '巨蟹', '狮子', '处女', '天秤', '天蝎', '射手', '摩羯', '水瓶', '双鱼'];
const astroChart = (points: Array<[id: string, name: string, longitude: number]>) => ({
  points: points.map(([id, name, longitude]) => ({
    id, name, longitude, sign: zodiacSigns[Math.floor(longitude / 30)], degreeInSign: longitude % 30, house: 1,
  })),
  houses: zodiacSigns.map((sign, index) => ({ house: index + 1, longitude: 30 * index, sign, degreeInSign: 0 })),
  aspects: [{ first: 'sun', second: 'moon', type: 'conjunction', name: '合相' }],
});

test('Astrolabe synastry switches between natal, midpoint, Davison and available Marks charts', (t) => {
  const { host, element } = installDom(t);
  const chart = astroChart([['sun', '太阳', 12]]);
  const data = {
    input: { person1: { name: '甲' }, person2: { name: '乙' } },
    charts: { person1: chart, person2: chart },
    composite: chart,
    davison: chart,
    marks: { person1ToPerson2: chart },
    aspects: [null, { label: '拱相', person1Name: '太阳', person2Name: '月亮' }],
  };
  assert.equal(renderAstrolabeSynastryBoard(element, data, { data }, renderAstrolabeBoard), true);
  assert.equal(host.firstChild?.getAttribute('aria-label'), '星盘合盘跨盘相位摘要');
  assert.match(host.textContent, /甲太阳 拱相 乙月亮/);

  const tabClass = '.workspace-prompt-focus-pill';
  assert.deepEqual(host.querySelectorAll(tabClass).map((node) => node.textContent), [
    '比较盘与本命', '组合中点盘', '时空盘 (Davison)', '甲对乙马盘',
  ]);
  const assertView = (index: number, titles: string[]) => {
    const tab = host.querySelectorAll(tabClass)[index]!;
    tab.click();
    assert.equal(query(host, `${tabClass}.is-active`).textContent, tab.textContent);
    assert.deepEqual(host.querySelectorAll('.board-title').map((node) => node.textContent), titles);
  };
  assertView(0, ['甲 · 西洋占星星盘', '乙 · 西洋占星星盘']);
  assertView(1, ['中点组合盘 · 西洋占星星盘']);
  assertView(2, ['时空盘 (Davison) · 西洋占星星盘']);
  assertView(3, ['甲对乙马盘 · 西洋占星星盘']);
  assertView(0, ['甲 · 西洋占星星盘', '乙 · 西洋占星星盘']);
});

test('Astrolabe synastry accepts one available chart and rejects missing chart and aspect data', (t) => {
  const { host, element } = installDom(t);
  assert.equal(renderAstrolabeSynastryBoard(element, undefined, null, renderAstrolabeBoard), false);
  host.replaceChildren();
  const sparse = { charts: { person2: astroChart([['moon', '月亮', 35]]) }, aspects: [null], receptions: null };
  assert.equal(renderAstrolabeSynastryBoard(element, sparse, sparse, renderAstrolabeBoard), true);
  assert.match(host.textContent, /命主一 × 命主二/);
  assert.equal(query(host, '.board-title').textContent, '命主二 · 西洋占星星盘');
  assert.equal(host.querySelector('.workspace-prompt-focus-pill'), null);
});

test('Taiyi renders all nine palaces and updates details with sparse count data', (t) => {
  const { host, element } = installDom(t);
  assert.equal(renderTaiyiBoard(element, 'taiyi', {}), false);
  assert.equal(renderTaiyiBoard(element, 'taiyi', { chart: { lordCount: 0 } }), true);
  assert.equal(host.querySelectorAll('button.ty-palace').length, 9);
  assert.match(host.textContent, /主0/);
  assert.equal(query(host, '.ty-palace.is-selected').classList.contains('is-center'), true);
  const detail = query(host, '.ty-detail-card');
  const previous = detail.textContent;
  const target = host.querySelectorAll('.ty-palace')[0]!;
  target.click();
  assert.equal(target.getAttribute('aria-pressed'), 'true');
  assert.notEqual(detail.textContent, previous);
});

test('Qimen renders a calculated nine-palace chart and disables missing palace cells', async (t) => {
  const result = await example('qimen');
  const { host, element } = installDom(t);
  assert.equal(renderQimenBoard(element, 'qimen', result.data), true);
  assert.equal(host.querySelectorAll('button.qm-palace').length, 9);
  const selected = query(host, '.qm-palace.is-selected');
  const target = host.querySelectorAll('.qm-palace').find((node) => node !== selected && !node.disabled)!;
  target.click();
  assert.equal(selected.getAttribute('aria-pressed'), 'false');
  assert.equal(target.getAttribute('aria-pressed'), 'true');
  assert.match(query(host, '.qm-detail-title').textContent, /宫/);

  host.replaceChildren();
  assert.equal(renderQimenBoard(element, 'qimen', { jiuGongGe: [null, { gong: 5 }] }), true);
  assert.equal(host.querySelectorAll('.qm-palace').filter((node) => node.disabled).length, 8);
  assert.equal(query(host, '.qm-palace.is-selected').classList.contains('is-center'), true);
  assert.equal(renderQimenBoard(element, 'qimen', { jiuGongGe: [null] }), false);
});

test('Hexagram renders six lines, two moving lines and selectable details', async (t) => {
  const result = await example('liuyao');
  const { host, element } = installDom(t);
  assert.equal(renderHexagramBoard(element, 'liuyao', { yaosDetail: [null] }), false);
  assert.equal(renderHexagramBoard(element, 'liuyao', result.data), true);
  assert.equal(host.querySelectorAll('.hx-liuyao-row').length, 6);
  assert.equal(host.querySelectorAll('.hx-liuyao-row.is-changing').length, 2);
  const detail = query(host, '.hx-detail-card');
  const previous = detail.textContent;
  const target = host.querySelectorAll('.hx-liuyao-row').find((node) => !node.classList.contains('is-selected'))!;
  target.click();
  assert.equal(target.getAttribute('aria-pressed'), 'true');
  assert.notEqual(detail.textContent, previous);
});

test('Liuren renders the plate, four lessons and three transmissions, and supports a transmission-only result', async (t) => {
  const result = await example('liuren');
  const { host, element } = installDom(t);
  assert.equal(renderLiurenBoard(element, 'liuren', result.data), true);
  assert.equal(host.querySelectorAll('.lr-script-cell').length, 12);
  assert.equal(query(host, '.lr-lessons-cols').children.length, 4);
  assert.equal(query(host, '.lr-trans-cols').children.length, 3);
  host.replaceChildren();
  assert.equal(renderLiurenBoard(element, 'liuren', { threeTransmissions: [null, { branch: '子' }] }), true);
  assert.equal(host.querySelector('.lr-script-plate'), null);
  assert.equal(query(host, '.lr-trans-cols').children.length, 1);
  assert.equal(query(host, '.lr-col-main').textContent, '子');
  assert.equal(renderLiurenBoard(element, 'liuren', {}), false);
});

test('Maya renders the wavespell and updates the selected oracle, with a minimal Kin fallback', async (t) => {
  const result = await example('maya');
  const { host, element } = installDom(t);
  assert.equal(renderMayaBoard(element, result), true);
  assert.equal(host.querySelectorAll('.maya-wavespell-step').length, 13);
  assert.equal(host.querySelectorAll('.maya-wavespell-step.is-current').length, 1);
  assert.equal(host.querySelectorAll('.maya-oracle-tile').length, 5);
  const detail = query(host, '.maya-oracle-detail');
  const previous = detail.textContent;
  const guide = host.querySelectorAll('.maya-oracle-tile').find((node) => node.textContent.startsWith('指引'))!;
  guide.click();
  assert.equal(guide.getAttribute('aria-pressed'), 'true');
  assert.notEqual(detail.textContent, previous);
  assert.match(detail.textContent, /指引/);

  host.replaceChildren();
  assert.equal(renderMayaBoard(element, { kin: 1, fullName: '磁性红龙' }), true);
  assert.match(host.textContent, /Kin 1.*磁性红龙/);
  assert.equal(host.querySelector('.maya-oracle-card'), null);
  assert.equal(renderMayaBoard(element, { kin: 1 }), false);
});

test('Runes renders a reversed known rune and a sparse rune with the fallback glyph', (t) => {
  const { host, element } = installDom(t);
  assert.equal(renderRunesBoard(element, { drawn: [null] }), false);
  assert.equal(renderRunesBoard(element, { drawn: [
    { reversed: true, rune: { id: 'fehu', nameZh: '费胡', symbol: 'ᚠ', reversible: true } },
    {},
  ] }), true);
  assert.equal(host.querySelectorAll('.rune-art-card').length, 2);
  assert.equal(host.querySelectorAll('.rune-art-card.is-reversed').length, 1);
  assert.deepEqual(host.querySelectorAll('.rune-stone-fallback-glyph').map((node) => node.textContent), ['ᚠ', '᛭']);
  assert.match(host.textContent, /逆位 1.*第 2 位.*未知符文/);
});

test('Fortune renders zero scores and handles missing optional dimensions', (t) => {
  const { host, element } = installDom(t);
  assert.equal(renderFortuneBoard(element, { overview: {} }), false);
  assert.equal(renderFortuneBoard(element, { overview: {}, calendar: {} }), true);
  assert.match(host.textContent, /平稳 · 70分/);
  assert.equal(host.querySelector('.al-hour-card'), null);

  host.replaceChildren();
  const data = {
    mode: 'personalized', caseName: '示例', targetLabel: '今日', scopeLabel: '运势',
    overview: { overallScore: 0, overallTier: '谨慎', dimensions: [null, { label: '事业', trend: '谨', score: 0 }] },
    calendar: { targetDate: '2026-06-15', ganzhi: { day: '甲子' } },
  };
  assert.equal(renderFortuneBoard(element, data), true);
  assert.match(host.textContent, /今日运势.*定制 · 示例.*谨慎 · 0分/);
  assert.match(query(host, '.al-hour-card.is-bad').textContent, /事业.*谨 · 0分/);
  assert.match(host.textContent, /2026-06-15.*甲子日/);
});

test('Qizheng separates stars across 0° without displacing their longitude dots', (t) => {
  const { host, element } = installDom(t);
  const angleOf = (node: DomElement, x: string, y: string) =>
    (Math.atan2(Number(node.getAttribute(x)) - 220, 220 - Number(node.getAttribute(y))) * 180 / Math.PI + 360) % 360;
  const separation = (a: number, b: number) => Math.abs((a - b + 540) % 360 - 180);

  for (const longitudes of [[358, 1], [348, 352, 355, 358, 1, 4, 8]]) {
    host.replaceChildren();
    const stars = longitudes.map((longitude, index) => ({ name: `星${index}`, key: String(index), longitude }));
    assert.equal(renderQizhengBoard(element, 'qizheng', { stars }), true);
    const angles = host.querySelectorAll('.qz-star-text').map((label) => angleOf(label, 'x', 'y'));
    const dots = host.querySelectorAll('.qz-star-dot').map((dot) => angleOf(dot, 'cx', 'cy'));
    assert.equal(angles.length, stars.length);
    const sortedLongitudes = [...longitudes].sort((a, b) => a - b);
    for (const [index, angle] of angles.entries()) {
      assert.ok(separation(dots[index]!, sortedLongitudes[index]!) < 0.05);
      assert.ok(separation(angle, 0) < 60, `Label left the seam cluster at ${angle}°`);
      for (const other of angles.slice(index + 1)) {
        assert.ok(separation(angle, other) > 13.85, `Labels are too close at ${angle}° and ${other}°`);
      }
    }
  }
});

test('Astrolabe separates a five-planet stellium and activates SVG markers with Enter and Space', async (t) => {
  const { host, element } = installDom(t);
  const disposer = createBoardDisposer();
  const chart = astroChart([
    ['sun', '太阳', 359.9], ['moon', '月亮', 359.9], ['mercury', '水星', 0.1],
    ['venus', '金星', 359.9], ['mars', '火星', 0.2],
  ]);
  const render = await BOARD_REGISTRY.astrolabe!.load();
  assert.equal(render(element, { effectiveMethod: 'astrolabe', data: chart, result: chart }, disposer), true);
  const markers = host.querySelectorAll('g.astrolabe-planet-marker');
  assert.equal(markers.length, 5);
  assert.equal(query(host, 'svg.astrolabe-svg').getAttribute('role'), 'group');
  const positions = markers.map((marker, index) => {
    assert.equal(marker.getAttribute('tabindex'), '0');
    assert.equal(marker.getAttribute('role'), 'button');
    assert.ok(marker.getAttribute('aria-label')?.includes(chart.points[index]!.name));
    assert.ok(marker.getAttribute('aria-label')?.includes(chart.points[index]!.sign!));
    const circle = query(marker, '.astrolabe-planet-dot');
    return [Number(circle.getAttribute('cx')), Number(circle.getAttribute('cy'))] as const;
  });
  for (const [index, [x, y]] of positions.entries()) {
    assert.ok(Math.hypot(x - 210, y - 210) >= 79.99);
    for (const [otherX, otherY] of positions.slice(index + 1)) {
      assert.ok(Math.hypot(x - otherX, y - otherY) >= 24, 'Planet circles do not intersect');
    }
  }
  assert.equal(keydown(markers[0]!, 'ArrowRight'), false);
  assert.equal(host.querySelector('.astrolabe-planet-marker.is-active'), null);
  assert.equal(keydown(markers[0]!, 'Enter'), true);
  assert.equal(query(host, '.astrolabe-planet-marker.is-active'), markers[0]);
  assert.ok(query(host, '.astrolabe-planet-row.is-active').textContent.includes('太阳'));
  assert.ok(query(host, '.astrolabe-aspect-line').classList.contains('is-highlighted'));
  assert.equal(keydown(markers[0]!, ' '), true);
  assert.equal(host.querySelector('.astrolabe-planet-marker.is-active'), null);
  assert.equal(keydown(markers[1]!, ' '), true);
  assert.equal(query(host, '.astrolabe-planet-marker.is-active'), markers[1]);
  markers[0]!.click();
  assert.equal(query(host, '.astrolabe-planet-marker.is-active'), markers[0]);
  disposer.dispose();
  assert.equal(keydown(markers[1]!, 'Enter'), false);
  markers[1]!.click();
  assert.equal(query(host, '.astrolabe-planet-marker.is-active'), markers[0]);
});

test('Horary fills missing cusps, renders sparse planets, and updates SVG selection with Enter and Space', async (t) => {
  const { host, element } = installDom(t);
  const disposer = createBoardDisposer();
  const data = {
    asc: { lon: 12 }, cusps: [12], querentLord: 'sun', quesitedHouse: 7,
    planets: {
      sun: { lon: 45, nameZh: '太阳', formattedDeg: '金牛 15°', house: 2 },
      moon: { lon: 82, nameZh: '月亮', signZh: '双子' },
      mars: { lon: 'invalid' },
    },
  };
  assert.equal(renderHoraryBoard(element, { asc: {} }), false);
  const render = await BOARD_REGISTRY.horary!.load();
  assert.equal(render(element, { effectiveMethod: 'horary', data, result: { data } }, disposer), true);
  assert.equal(host.querySelectorAll('.horary-house-num').length, 12);
  assert.equal(query(host, 'svg.horary-wheel-svg').getAttribute('role'), 'group');
  const markers = host.querySelectorAll('g.horary-planet-marker');
  assert.equal(markers.length, 2);
  for (const [index, marker] of markers.entries()) {
    assert.equal(marker.getAttribute('tabindex'), '0');
    assert.equal(marker.getAttribute('role'), 'button');
    assert.equal(marker.getAttribute('aria-label'), ['太阳 金牛 15°', '月亮 双子'][index]);
  }

  const detail = query(host, '.horary-wheel-detail');
  assert.equal(detail.getAttribute('aria-live'), 'polite');
  assert.equal(query(host, '.horary-planet-marker.is-selected'), markers[0]);
  assert.equal(keydown(markers[1]!, 'Enter'), true);
  assert.equal(query(host, '.horary-planet-marker.is-selected'), markers[1]);
  assert.match(detail.textContent, /月亮.*共征象/);
  assert.equal(keydown(markers[0]!, ' '), true);
  assert.match(detail.textContent, /太阳.*问卜方/);
  markers[1]!.click();
  assert.equal(query(host, '.horary-planet-marker.is-selected'), markers[1]);
  disposer.dispose();
  assert.equal(keydown(markers[0]!, ' '), false);
  markers[0]!.click();
  assert.equal(query(host, '.horary-planet-marker.is-selected'), markers[1]);
});

test('Scroll frames wait for the classics trigger and cancel on board disposal', async (t) => {
  const { host, element, frames, canceled, flushFrames } = installDom(t);
  const imports = new Set<string>();
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.endsWith('/web-boards/index.ts')) imports.add(specifier);
      if (specifier.endsWith('.css?url')) {
        const href = specifier.replace(/^\.\//, '/').replace('?url', '');
        return { url: `data:text/javascript,export default ${JSON.stringify(href)}`, shortCircuit: true };
      }
      if (context.parentURL?.endsWith('/web-boards/index.ts') && specifier === './classics-card') {
        return {
          url: 'data:text/javascript,export const buildBoardClassicsTrigger = (...args) => globalThis.r3BoardClassicsGate(...args)',
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hook.deregister());
  t.after(() => clearVisualBoard(element));

  let entered = Promise.withResolvers<string>();
  let release = Promise.withResolvers<null>();
  setGlobal(t, 'r3BoardClassicsGate', (method: string) => {
    entered.resolve(method);
    return release.promise;
  });
  const beginRender = async (method: Method, result: unknown) => {
    entered = Promise.withResolvers<string>();
    release = Promise.withResolvers<null>();
    const finishClassics = release.resolve;
    const pending = renderVisualBoard(element, method, result);
    assert.equal(await Promise.race([entered.promise, pending]), method);
    assert.equal(host.children.length, 0);
    assert.equal(frames.size, 0);
    flushFrames();
    return { pending, finishClassics: () => finishClassics(null) };
  };

  const boards = [
    { method: 'suyao', stripSelector: '.suyao-cycle-strip', count: 2 },
    { method: 'vedic', stripSelector: '.vedic-dasha-strip', count: 2 },
    { method: 'maya', stripSelector: '.maya-year-strip', count: 1 },
  ] as const;
  for (const { method, stripSelector, count } of boards) {
    await t.test(method, async () => {
      const input = methodExamples[method];
      const result = await calculate(method, method === 'vedic' ? input : {
        ...input, targetDate: { year: 2026, month: 6, day: 15 },
      });
      const early = await beginRender(method, result);
      clearVisualBoard(element);
      early.finishClassics();
      assert.equal(await early.pending, false);
      assert.equal(frames.size, 0);
      assert.equal(host.children.length, 0);

      const mounted = await beginRender(method, result);
      mounted.finishClassics();
      assert.equal(await mounted.pending, true);
      const strips = host.querySelectorAll(stripSelector);
      assert.equal(strips.length, count);
      assert.equal(frames.size, count);
      flushFrames();
      for (const strip of strips) {
        assert.equal(strip.isConnected, true);
        assert.equal(strip.detachedReads, 0);
        assert.equal(strip.scrollLeft, 130);
        assert.ok(strip.connectedReads > 0);
      }
      clearVisualBoard(element);

      const beforeFrame = await beginRender(method, result);
      beforeFrame.finishClassics();
      assert.equal(await beforeFrame.pending, true);
      const pendingIds = [...frames.keys()];
      const pendingStrips = host.querySelectorAll(stripSelector);
      assert.equal(pendingIds.length, count);
      clearVisualBoard(element);
      assert.deepEqual(canceled.slice(-count), pendingIds);
      assert.equal(frames.size, 0);
      flushFrames();
      assert.deepEqual(pendingStrips.map((strip) => [strip.connectedReads, strip.detachedReads, strip.scrollLeft]),
        Array.from({ length: count }, () => [0, 0, 0]));
    });
  }

  await t.test('Minglu registry loads its own module without preloading Bazi', async () => {
    imports.clear();
    assert.equal(typeof await BOARD_REGISTRY.minglu?.load(), 'function');
    assert.ok(imports.has('./minglu-wiki-board'));
    assert.equal(imports.has('./bazi-board'), false);
  });
});
