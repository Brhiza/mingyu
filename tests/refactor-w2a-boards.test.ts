import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { methodExamples } from '../scripts/method-examples.mjs';
import { calculate } from '../src/core';
import { methodIds, type Method } from '../src/method-meta';
import { asArray, asNumber, asRecord, asString } from '../src/lib/record-coerce';
import { BOARD_REGISTRY, clearVisualBoard, preloadVisualBoardAssets, renderVisualBoard } from '../src/web-boards';
import * as dom from '../src/web-boards/dom';
import { appendZodiacHouseWheel, buildArcPath, buildWedgePath, polarXY, toWheelPoint } from '../src/web-boards/wheel-svg';

class ElementStub extends EventTarget {
  children: ElementStub[] = [];
  parentElement: ElementStub | null = null;
  className = '';
  hidden = false;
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
  get childElementCount() { return this.children.length; }
  get firstChild() { return this.children[0] ?? null; }
  get firstElementChild() { return this.firstChild; }
  get isConnected(): boolean { return this.tag === 'body' || Boolean(this.parentElement?.isConnected); }
  get src() { return this.getAttribute('src') ?? ''; }
  set src(value: string) { this.setAttribute('src', value); }
  getAttribute(name: string) {
    if (name === 'class') return this.className;
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
      return this.dataset[key] ?? this.attributes.get(name) ?? null;
    }
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string) {
    if (name === 'class') this.className = String(value);
    else this.attributes.set(name, String(value));
  }
  removeAttribute(name: string) { this.attributes.delete(name); }
  append(...nodes: (ElementStub | string)[]) {
    for (const node of nodes) {
      const child = typeof node === 'string' ? new ElementStub('#text', node) : node;
      if (child.tag === '#fragment') { this.append(...child.children); continue; }
      child.remove();
      child.parentElement = this;
      this.children.push(child);
      if (child.tag === 'link') queueMicrotask(() => child.dispatchEvent(new Event('load')));
    }
  }
  appendChild(node: ElementStub) { this.append(node); return node; }
  insertBefore(node: ElementStub, before: ElementStub | null) {
    if (!before) return this.appendChild(node);
    node.remove();
    node.parentElement = this;
    this.children.splice(this.children.indexOf(before), 0, node);
    return node;
  }
  replaceChildren(...nodes: (ElementStub | string)[]) {
    for (const child of [...this.children]) child.remove();
    this.text = '';
    this.append(...nodes);
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
  }
  contains(node: ElementStub): boolean {
    return this === node || this.children.some((child) => child.contains(node));
  }
  focus() {}
  scrollTo() {}
  scrollIntoView() {}
  click() { this.dispatchEvent(new Event('click')); }
  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const [base, name, value] = part.trim().match(/^([^\[]*)(?:\[([^=\]]+)(?:="([^"]+)")?\])?$/)?.slice(1) ?? [];
      if (base === undefined) return false;
      const [tag, ...classes] = base.split('.');
      return (!tag || tag === this.tag) && classes.every((cls) => this.classList.contains(cls))
        && (!name || (value === undefined ? this.getAttribute(name) !== null : this.getAttribute(name) === value));
    });
  }
  querySelectorAll(selector: string): ElementStub[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

class ButtonStub extends ElementStub {}

const element = (node: ElementStub) => node as unknown as HTMLElement;
const stub = (node: Element) => node as unknown as ElementStub;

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
    body, head, activeElement: body, documentElement: new ElementStub('html'),
    createElement: (tag: string) => tag === 'button' ? new ButtonStub(tag) : new ElementStub(tag),
    createElementNS: (_namespace: string, tag: string) => new ElementStub(tag),
    createTextNode: (text: string) => new ElementStub('#text', text),
    createDocumentFragment: () => new ElementStub('#fragment'),
    getElementById: () => null,
    querySelector: (selector: string) => body.querySelector(selector),
    querySelectorAll: (selector: string) => body.querySelectorAll(selector),
  });
  setGlobal(t, 'document', document);
  setGlobal(t, 'HTMLElement', ElementStub);
  setGlobal(t, 'HTMLButtonElement', ButtonStub);
  setGlobal(t, 'requestAnimationFrame', () => 1);
  setGlobal(t, 'cancelAnimationFrame', () => {});
  const host = new ElementStub('main');
  body.append(host);
  return { document, host };
}

const routes = {
  'bazi-board': ['bazi'],
  'ziwei-board': ['ziwei'],
  'synastry-boards': ['bazi-synastry', 'ziwei-synastry', 'astrolabe-synastry', 'bazi-ziwei', 'instant'],
  'minglu-wiki-board': ['minglu'],
  'astrolabe-board': ['astrolabe'],
  'qimen-board': ['qimen', 'qimen-lifetime', 'xuankong', 'residential'],
  'hexagram-board': ['liuyao', 'meihua'],
  'cards-board': ['tarot', 'lenormand', 'ssgw', 'sanshan-shengbei', 'zhuge'],
  'liuren-board': ['liuren', 'jinkoujue'],
  'taiyi-board': ['taiyi', 'huangji-jingshi', 'huangji'],
  'qizheng-board': ['qizheng'],
  'vedic-board': ['vedic'],
  'suyao-board': ['suyao'],
  'human-design-board': ['human-design'],
  'maya-board': ['maya'],
  'runes-board': ['runes'],
  'ziwei-cards-board': ['ziwei-cards'],
  'yapai-board': ['yapai'],
  'horary-board': ['horary'],
  'fortune-board': ['fortune'],
  'tradition-boards': ['bazhai', 'almanac', 'chinese-name', 'chinese-naming', 'character-query', 'xiaoliuren', 'wuyun-liuqi', 'number-energy'],
} as const satisfies Record<string, readonly (Method | 'huangji')[]>;

const withoutBoard = ['calendar', 'zhouyi', 'bazi-reverse', 'astrolabe-range', 'qizheng-range'] satisfies Method[];

test('注册表覆盖每个盘面方法，预加载和挂载走同一个模块', async (t) => {
  assert.deepEqual(Object.keys(BOARD_REGISTRY).sort(),
    methodIds.filter((method) => method !== 'random-divination' && !withoutBoard.some((id) => id === method)).sort());
  assert.deepEqual(Object.values(routes).flat().filter((method) => method !== 'huangji').sort(), Object.keys(BOARD_REGISTRY).sort());

  const results = new Map(await Promise.all(Object.keys(BOARD_REGISTRY).map(async (id) => {
    const method = id as Method;
    return [method, await calculate(method, methodExamples[method])] as const;
  })));
  const { host } = installDom(t);
  const imports = new Set<string>();
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL?.endsWith('/web-boards/index.ts')) imports.add(specifier);
      if (specifier.endsWith('.css?url')) {
        const href = specifier.replace(/^\.\//, '/').replace('?url', '');
        return { url: `data:text/javascript,export default "${href}"`, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hook.deregister());

  for (const [module, methods] of Object.entries(routes)) {
    for (const method of methods) {
      imports.clear();
      preloadVisualBoardAssets(method);
      assert.ok(imports.has(`./${module}`), `${method} 预加载模块`);
      if (method === 'xuankong' || method === 'residential') {
        assert.ok(!imports.has('./tradition-boards'), method);
      }
      const result = results.get(method === 'huangji' ? 'huangji-jingshi' : method);
      assert.equal(await renderVisualBoard(element(host), method, result), true, method);
      assert.equal(host.hidden, false, method);
      assert.ok(host.childElementCount > 0, method);
      const ariaLabel = BOARD_REGISTRY[method === 'huangji' ? 'huangji-jingshi' : method]?.ariaLabel;
      if (ariaLabel) assert.equal(host.firstElementChild?.getAttribute('aria-label'), ariaLabel, method);
      if (method === 'qimen-lifetime') assert.ok(host.querySelector('.al-hours-grid'));
      const synastryLabels: Partial<Record<Method, string>> = {
        'bazi-synastry': '八字合盘关系摘要',
        'ziwei-synastry': '紫微合盘叠宫与四化摘要',
        'astrolabe-synastry': '星盘合盘跨盘相位摘要',
      };
      const synastryLabel = method === 'huangji' ? undefined : synastryLabels[method];
      if (synastryLabel) assert.equal(host.firstElementChild?.getAttribute('aria-label'), synastryLabel);
      clearVisualBoard(element(host));
      assert.equal(host.hidden, true);
      assert.equal(host.childElementCount, 0);
    }
  }

  for (const method of withoutBoard) {
    assert.equal(await renderVisualBoard(element(host), method, { data: {} }), false, method);
  }
  const random = { data: { selectedMethod: 'chinese-name', result: results.get('chinese-name') } };
  assert.equal(await renderVisualBoard(element(host), 'random-divination', random), true);
  assert.match(host.textContent, /欧阳知远/);
});

test('圆盘基元保留坐标方向、圆弧旗标和西洋双盘环层差异', (t) => {
  installDom(t);
  const [x, y] = polarXY(210, 210, 100, 90);
  assert.deepEqual([x, y], [310, 210]);
  assert.equal(toWheelPoint(20, 20, 100).x, 110);
  assert.equal(toWheelPoint(110, 20, 100).y, 310);
  assert.match(buildArcPath(210, 210, 100, 0, 270), / A 100 100 0 1 1 /);
  assert.match(buildWedgePath(210, 210, 50, 100, 0, 270), / A 100 100 0 1 1 .* A 50 50 0 1 0 .* Z$/);

  const houses = Array.from({ length: 12 }, (_, index) => ({ house: index + 1, longitude: index * 30 }));
  for (const variant of ['astrolabe', 'horary'] as const) {
    const wheel = dom.svgEl('svg');
    appendZodiacHouseWheel(wheel, dom.svgEl, { variant, ascLongitude: 0, houses, quesitedHouse: 7 });
    const rendered = stub(wheel);
    assert.equal(rendered.querySelectorAll('circle').length, 3);
    assert.equal(rendered.querySelectorAll(`.${variant}-house-line.is-angle`).length, 4);
    assert.deepEqual(rendered.querySelectorAll(`.${variant}-house-num`).map((n) => n.textContent),
      ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']);
    assert.equal(rendered.querySelectorAll('.astrolabe-degree-tick').length, variant === 'astrolabe' ? 24 : 0);
    const aries = rendered.querySelector(`.${variant}-zodiac-label`);
    assert.equal(aries?.textContent, variant === 'astrolabe' ? '♈\uFE0E' : '♈');
    assert.equal(rendered.querySelector('.is-quesited')?.textContent, variant === 'horary' ? 'VII' : undefined);
  }
});

test('宿曜双盘共用几何、初选及鼠标和键盘交互，各自保留宿数和标签', async (t) => {
  const result = await calculate('suyao', methodExamples.suyao);
  const { renderSuyaoBoard } = await import('../src/web-boards/suyao-board');
  const { host } = installDom(t);
  assert.ok(renderSuyaoBoard(element(host), result));
  const wheels = host.querySelectorAll('.suyao-wheel-card');
  assert.equal(wheels.length, 2);
  const rings = ['.suyao-ring-outer', '.suyao-ring-mid', '.suyao-ring-inner', '.suyao-ring-core'];
  for (const [index, [count, label]] of [
    [27, '宿曜二十七宿三九星宿盘'], [28, '中国传统二十八星宿演禽盘'],
  ].entries()) {
    const wheel = wheels[index]!;
    assert.equal(wheel.querySelector('svg')?.getAttribute('aria-label'), label);
    assert.deepEqual(rings.map((selector) => wheel.querySelector(selector)?.getAttribute('r')), ['191', '148', '112', '70']);
    assert.equal(wheel.querySelectorAll('.suyao-quad-arc').length, 4);
    const sectors = wheel.querySelectorAll('.suyao-sector');
    assert.equal(sectors.length, count);
    assert.equal(wheel.querySelectorAll('.suyao-sector.is-ox').length, count === 28 ? 1 : 0);
    assert.equal(wheel.querySelector('.suyao-sector.is-selected'), wheel.querySelector('.suyao-sector.is-natal'));
    const labelOf = (sector: ElementStub) => sector.getAttribute('aria-label')?.split('（')[0];
    const detail = wheel.querySelector('.suyao-wheel-detail')!;
    assert.equal(detail.getAttribute('aria-live'), 'polite');
    sectors[1]!.click();
    assert.equal(detail.querySelector('.suyao-wheel-detail-title')?.textContent, labelOf(sectors[1]!));
    const key = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Enter' });
    sectors[2]!.dispatchEvent(key);
    assert.ok(key.defaultPrevented);
    assert.deepEqual(wheel.querySelectorAll('.suyao-sector.is-selected'), [sectors[2]]);
    assert.equal(detail.querySelector('.suyao-wheel-detail-title')?.textContent, labelOf(sectors[2]!));
  }
});

test('小卡片网格、数据转换和牌面兼容入口保持原有 DOM 契约', async (t) => {
  const { host } = installDom(t);
  assert.deepEqual([dom.asRecord, dom.asArray, dom.asString, dom.asNumber], [asRecord, asArray, asString, asNumber]);
  assert.equal(asRecord([]), undefined);
  assert.equal(asNumber('1'), undefined);
  assert.equal(asNumber(Infinity), undefined);
  assert.equal(asString(''), undefined);
  const section = dom.createBoardSection('阶段', dom.createMiniCardGrid([1, 2], (index) => index === 1 ? {
    title: '第一阶', tone: 'good', badge: dom.el('span', 'wb-badge wb-badge-accent', '值符'),
    range: '甲子', note: '2026 ~ 2035',
  } : { title: '第二阶', compact: true }));
  const oldGrid = dom.el('div', 'lr-section',
    dom.el('h4', 'lr-section-title', '阶段'),
    dom.el('div', 'al-hours-grid',
      dom.el('div', 'al-hour-card is-good',
        dom.el('div', 'al-hour-top', dom.el('strong', 'al-hour-name', '第一阶'), dom.el('span', 'wb-badge wb-badge-accent', '值符')),
        dom.el('div', 'al-hour-range', '甲子'), dom.el('div', 'al-hour-yi', '2026 ~ 2035')),
      dom.el('div', 'al-hour-card', dom.el('strong', 'al-hour-name', '第二阶'))));
  const shape = (node: ElementStub): unknown => [node.tag, node.className, node.textContent, node.children.map(shape)];
  assert.deepEqual(shape(stub(section)), shape(stub(oldGrid)));

  const [faces, ziwei, yapai, legacy] = await Promise.all([
    import('../src/web-boards/deck-faces'), import('../src/web-boards/ziwei-cards-board'),
    import('../src/web-boards/yapai-board'), import('../src/web-boards/tarot-card-art'),
  ]);
  assert.equal(ziwei.getZiweiCardImageUrl, legacy.getZiweiCardImageUrl);
  assert.equal(ziwei.getZiweiCardBackUrl, legacy.getZiweiCardBackUrl);
  const starData = { nameZh: '紫微', groupZh: '主星', element: '土', siHua: '化权' } as const;
  const star = stub(ziwei.createZiweiCardFace(starData, { interactive: true }));
  assert.deepEqual(shape(star), shape(stub(faces.createZiweiCardFace(
    { ...starData, id: 'ziwei', number: 1 }, { interactive: true },
  ))));
  assert.equal(star.tag, 'button');
  assert.equal(star.getAttribute('aria-label'), '查看紫微星情，主星，五行属土，化权');
  assert.equal(star.dataset.ziweiNumber, '1');
  assert.equal(star.querySelector('.ziwei-star-element')?.getAttribute('aria-label'), '五行属土');
  assert.equal(star.querySelector('.ziwei-star-sihua')?.textContent, '化权');

  const tileData = { id: 1, nameZh: '天牌', topPip: 6, bottomPip: 6 } as const;
  const tile = stub(yapai.createYapaiTileFace(tileData));
  assert.deepEqual(shape(tile), shape(stub(faces.createYapaiTileFace({ ...tileData, topRedPips: 3, bottomRedPips: 3 }))));
  assert.equal(tile.getAttribute('aria-label'), '天牌，上 6 点，下 6 点');
  assert.equal(tile.querySelectorAll('circle[fill="#a72d25"]').length, 6);

  const tarot = stub(legacy.createTarotCardFace({ id: 1, name: '愚者', reversed: true }));
  host.append(tarot);
  const image = tarot.querySelector('.tarot-art-deck-img')!;
  assert.equal(image.src, '/cards/tarot/000.webp');
  image.dispatchEvent(new Event('error'));
  assert.equal(tarot.querySelector('.tarot-card-text-fallback')?.textContent, '愚者逆位');
  assert.equal(legacy.getLenormandCardImageUrl({ id: 2, name: '' }), '/cards/lenormand/002.webp');
  assert.equal(legacy.getRuneCardImageUrl({ id: 'fehu' }), '/cards/runes/001.webp');
  assert.equal(legacy.buildLocalZiweiCardUrl(1, 'ziwei', new Set(['ziwei.webp'])), '/cards/ziwei-cards/ziwei.webp');
});

test('主题事件刷新已挂载牌面并在远程图片失败时回退', async (t) => {
  const { document, host } = installDom(t);
  const window = new EventTarget();
  setGlobal(t, 'window', window);
  setGlobal(t, 'navigator', { serviceWorker: { controller: {} } });
  const { loadAssetManifest, setCustomAssetOriginOverride } = await import('../src/remote-assets');
  const { createTarotCardFace } = await import('../src/web-boards/cards-board');
  const { createTarotCardBack } = await import('../src/web-boards/card-art-core');
  const origin = 'https://assets.example.test';
  const hash = '0123456789abcdef0123';
  setCustomAssetOriginOverride(origin);
  t.after(() => setCustomAssetOriginOverride(null));
  const files = ['000.webp', 'back.webp'].map((file) => ({
    path: `/divination-themes/skin-test/cards/tarot/${file}`, bytes: 128, hash,
  }));
  assert.ok(await loadAssetManifest({
    origin, forceRefresh: true,
    fetcher: async () => Response.json({ version: 1, packages: { 'theme:skin-test': { fingerprint: hash, files } } }),
  }));

  let clicks = 0;
  const face = stub(createTarotCardFace({ id: 1, name: '愚者' }));
  const back = stub(createTarotCardBack({ label: '抽牌', onClick: () => { clicks += 1; } }));
  host.append(face, back);
  back.click();
  assert.equal(clicks, 1);
  const image = face.querySelector('img')!;
  const backImage = back.querySelector('img')!;
  assert.equal(image.src, '/cards/tarot/000.webp');
  assert.equal(backImage.src, '/cards/lenormand/back.webp');

  document.documentElement.setAttribute('data-accent-theme', 'skin-test');
  window.dispatchEvent(new Event('mingyu:theme-changed'));
  const sourceOf = (url: string) => new URL(url, origin).searchParams.get('src');
  assert.equal(sourceOf(image.src), `${origin}${files[0]!.path}?asset=${hash}`);
  assert.equal(sourceOf(backImage.src), `${origin}${files[1]!.path}?asset=${hash}`);
  image.dispatchEvent(new Event('error'));
  assert.equal(image.src, '/cards/tarot/000.webp');
  assert.equal(face.querySelector('img'), image);

  document.documentElement.setAttribute('data-accent-theme', 'cinnabar');
  window.dispatchEvent(new Event('mingyu:remote-skins-loaded'));
  assert.equal(image.src, '/cards/tarot/000.webp');
  assert.equal(backImage.src, '/cards/lenormand/back.webp');
  assert.equal(image.dataset.fallbackApplied, undefined);
});
