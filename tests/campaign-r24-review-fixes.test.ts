import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { calculate } from '../src/core';
import { calculateAstrolabeRangeData } from '../src/systems/astrolabe-range';
import { DIVINATION_RECORDS_STORAGE_KEY } from '../src/v2-ui/history-codec';
import { ensureDivinationHistoryReady } from '../src/v2-ui/cases-store';
import { loadAssetManifest, setCustomAssetOriginOverride } from '../src/remote-assets';
import { destroyBoardModal } from '../src/web-boards/dom';
import { renderZiweiCardsBoard } from '../src/web-boards/ziwei-cards-board';
import { syncRenderedDeckArtwork } from '../src/web-boards/tarot-card-art';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function kebabToCamel(value: string) {
  return value.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

class DomNode extends EventTarget {
  className = '';
  text = '';
  src = '';
  alt = '';
  loading = '';
  draggable = false;
  inert = false;
  isConnected = true;
  children: DomNode[] = [];
  parentElement?: DomNode;
  readonly attributes = new Map<string, string>();
  readonly style = { cssText: '', setProperty() {} };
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
  get firstChild(): DomNode | null { return this.children[0] ?? null; }
  contains(target: DomNode | null): boolean {
    if (!target) return false;
    return target === this || this.children.some((child) => child.contains(target));
  }
  focus() {}
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    this.parentElement = undefined;
  }
  appendChild(child: DomNode) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child: DomNode, ref: DomNode | null) {
    child.parentElement = this;
    if (!ref) {
      this.children.push(child);
      return child;
    }
    const idx = this.children.indexOf(ref);
    if (idx < 0) this.children.push(child);
    else this.children.splice(idx, 0, child);
    return child;
  }
  append(...nodes: Array<DomNode | string>) {
    for (const node of nodes) {
      this.appendChild(typeof node === 'string' ? Object.assign(new DomNode('#text'), { text: node }) : node);
    }
  }
  get textContent(): string {
    return this.tag === '#text' ? this.text : (this.text + this.children.map((c) => c.textContent).join(''));
  }
  set textContent(value: string) { this.children = []; this.text = value; }
  matches(selector: string): boolean {
    const attrs = [...selector.matchAll(/\[([a-z0-9-]+)\]/gi)].map((m) => m[1]!);
    const base = selector.replace(/\[[^\]]+\]/g, '');
    const [tagPart, ...classParts] = base.split('.');
    if (tagPart && this.tag !== tagPart) return false;
    for (const cls of classParts) {
      if (cls && !this.classList.contains(cls)) return false;
    }
    for (const attr of attrs) {
      if (attr.startsWith('data-')) {
        const key = kebabToCamel(attr.slice(5));
        if (!(key in this.dataset)) return false;
      } else if (!this.attributes.has(attr)) {
        return false;
      }
    }
    return true;
  }
  querySelectorAll(selector: string): DomNode[] {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    return this.children.flatMap((child) => [
      ...(parts.some((part) => child.matches(part)) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  click() { this.dispatchEvent(new Event('click')); }
}

test('R24-1: IndexedDB 成功读取后不复活旧版仅元数据镜像的已删除占卜记录', async (t) => {
  const deletedLegacyMirror = {
    id: 'deleted-legacy-id',
    method: 'tarot',
    question: '已从 IndexedDB 删除的旧镜像',
    inputJson: '{}',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const fallbackWithFullResult = {
    id: 'local-full-id',
    method: 'tarot',
    question: '尚未落库 IndexedDB 的本地记录',
    inputJson: '{}',
    fullResult: { method: 'tarot', data: { cards: [] } },
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };

  const db = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx = {
        oncomplete() {},
        onerror() {},
        onabort() {},
        objectStore() {
          return {
            getAll() {
              const req = { result: [] as unknown[], onsuccess() {}, onerror() {} };
              queueMicrotask(() => req.onsuccess());
              return req;
            },
          };
        },
      };
      setImmediate(() => tx.oncomplete());
      return tx;
    },
  };
  setGlobal(t, 'indexedDB', {
    open() {
      const req = { result: db, onsuccess() {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  });
  setGlobal(t, 'localStorage', {
    getItem: (key: string) => key === DIVINATION_RECORDS_STORAGE_KEY
      ? JSON.stringify([deletedLegacyMirror, fallbackWithFullResult])
      : null,
    setItem() {},
  });

  const loaded = await ensureDivinationHistoryReady();
  assert.deepEqual(loaded.map((item) => item.id), ['local-full-id']);
});

test('R24-2: 显式指定 flow.techniques 不含 firdaria 时不计算法达星限也不参与范围切分', async () => {
  const birth = { year: 1995, month: 3, day: 15, hour: 12, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 };
  const reference = { kind: 'day' as const, year: 2026, month: 6, day: 15 };

  const transitOnly = await calculate('astrolabe', {
    question: '仅看行运',
    birth,
    flow: { reference, techniques: ['transit'] },
  });
  const flowOnly = transitOnly.data.flow as Record<string, unknown>;
  assert.equal(Object.hasOwn(flowOnly, 'firdaria'), false);
  assert.equal(transitOnly.prompt.text.includes('【古典法达星限】'), false);

  const defaultTechs = await calculate('astrolabe', {
    question: '默认推运',
    birth,
    flow: { reference },
  });
  assert.ok((defaultTechs.data.flow as Record<string, unknown>).firdaria);
  assert.ok(defaultTechs.prompt.text.includes('【古典法达星限】'));

  const TROPICAL_YEAR_MS = 365.24219 * 86_400_000;
  const refIso = new Date(Date.UTC(1995, 2, 15, 4, 0, 0) + 10 * TROPICAL_YEAR_MS).toISOString();
  const rangeTransitOnly = await calculateAstrolabeRangeData({
    question: '法达边界仅选行运',
    birth,
    range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
    flow: { reference: { kind: 'instant', at: refIso }, techniques: ['transit'] },
  });
  assert.equal(rangeTransitOnly.branches.length, 1);
  assert.equal(Object.hasOwn(rangeTransitOnly.branches[0]!.first.flow ?? {}, 'firdaria'), false);

  const rangeWithFirdaria = await calculateAstrolabeRangeData({
    question: '法达边界包含法达',
    birth,
    range: { start: '1995-03-15T04:00:00Z', end: '1995-03-15T04:00:02Z', pageSize: 2 },
    flow: { reference: { kind: 'instant', at: refIso }, techniques: ['transit', 'firdaria' as unknown as 'transit'] },
  });
  assert.equal(rangeWithFirdaria.branches.length, 2);
});

test('R24-3: 切换皮肤加载或移除紫微组合与四化缩略图时实时增删并同步弹层', async (t) => {
  class TestButton extends DomNode {}
  const root = new DomNode('div');
  const documentElement = new DomNode('html');
  const head = new DomNode('head');
  const docBody = new DomNode('body');
  root.appendChild(docBody);
  documentElement.setAttribute('data-accent-theme', 'cinnabar');

  const doc = Object.assign(new EventTarget(), {
    documentElement,
    head,
    body: docBody,
    activeElement: null as DomNode | null,
    createElement: (tag: string) => tag === 'button' ? new TestButton(tag) : new DomNode(tag),
    createElementNS: (_ns: string, tag: string) => new DomNode(tag),
    createTextNode: (text: string) => Object.assign(new DomNode('#text'), { text }),
    querySelectorAll: (selector: string) => root.querySelectorAll(selector),
    querySelector: (selector: string) => root.querySelector(selector),
    getElementById: () => null,
  });
  setGlobal(t, 'document', doc);
  setGlobal(t, 'HTMLElement', DomNode);
  setGlobal(t, 'HTMLButtonElement', TestButton);
  setGlobal(t, 'navigator', { serviceWorker: { controller: {} } });
  setGlobal(t, 'window', new EventTarget());
  t.after(() => setCustomAssetOriginOverride(null));

  const result = await calculate('ziwei-cards', {
    question: '切换皮肤缩略图同步测试',
    ziweiCards: {
      spread: 'three',
      selectionMode: 'manual',
      siHuaStem: '甲',
      manualCardIds: ['qisha', 'pojun', 'tanlang'],
    },
  });
  const comboIds = (result.data.combinations as Array<{ id: string }>).map((item) => item.id);
  assert.ok(comboIds.length >= 1);

  const hash = '0123456789abcdef0123';
  const skinFiles = (skinId: string) => [
    ...comboIds.map((comboId) => ({ path: `/divination-themes/${skinId}/cards/ziwei-cards/combinations/${comboId}.webp`, bytes: 128, hash })),
    ...(['lu', 'quan', 'ke', 'ji'] as const).map((slug) => ({
      path: `/divination-themes/${skinId}/cards/ziwei-cards/sihua/${slug}.webp`,
      bytes: 128,
      hash,
    })),
  ];
  setCustomAssetOriginOverride('https://assets.example.test');
  const manifest = await loadAssetManifest({
    forceRefresh: true,
    origin: 'https://assets.example.test',
    fetcher: (async () => new Response(JSON.stringify({
      version: 1,
      packages: {
        'theme:skin-a': { fingerprint: hash, files: skinFiles('skin-a') },
        'theme:skin-b': { fingerprint: hash, files: skinFiles('skin-b') },
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch,
  });
  assert.ok(manifest);

  const boardHost = new DomNode('div');
  docBody.appendChild(boardHost);
  assert.equal(renderZiweiCardsBoard(boardHost as unknown as HTMLElement, result), true);
  const trigger = boardHost.querySelectorAll('button').find((btn) => /星曜组合与四化牌象/.test(btn.textContent));
  assert.ok(trigger, '应渲染「星曜组合与四化牌象」详情按钮');

  // 初始内置皮肤无组合/四化图时，打开弹层不渲染缩略图但保留条目标记
  trigger.click();
  const openedModalBody = docBody.querySelector('.wb-info-modal-body');
  assert.ok(openedModalBody);
  const comboRowsBefore = openedModalBody.querySelectorAll('.cb-combo-item[data-ziwei-combo-id]');
  const sihuaRowsBefore = openedModalBody.querySelectorAll('.cb-combo-item[data-ziwei-sihua]');
  assert.ok(comboRowsBefore.length >= 1);
  assert.ok(sihuaRowsBefore.length >= 1);
  assert.equal(openedModalBody.querySelectorAll('img.cb-combo-thumb').length, 0);
  assert.equal(comboRowsBefore[0]!.classList.contains('has-artwork'), false);

  // 切换到远程皮肤后调用 syncRenderedDeckArtwork()，原已打开的无图条目应补全 <img> 与 has-artwork
  documentElement.setAttribute('data-accent-theme', 'skin-a');
  syncRenderedDeckArtwork();
  const thumbsAfterAdd = openedModalBody.querySelectorAll('img.cb-combo-thumb');
  assert.equal(thumbsAfterAdd.length, comboRowsBefore.length + sihuaRowsBefore.length);
  assert.ok(thumbsAfterAdd.every((img) => img.src.includes(encodeURIComponent('/divination-themes/skin-a/'))));
  assert.equal(comboRowsBefore[0]!.classList.contains('has-artwork'), true);

  // 切回无图主题后调用 syncRenderedDeckArtwork()，应移除缩略图并去掉 has-artwork
  documentElement.setAttribute('data-accent-theme', 'cinnabar');
  syncRenderedDeckArtwork();
  assert.equal(openedModalBody.querySelectorAll('img.cb-combo-thumb').length, 0);
  assert.equal(comboRowsBefore[0]!.classList.contains('has-artwork'), false);

  // 再次切回远程皮肤并重新点击按钮打开新弹层，也应直接带有新皮肤缩略图
  documentElement.setAttribute('data-accent-theme', 'skin-b');
  trigger.click();
  const reopenedBodies = docBody.querySelectorAll('.wb-info-modal-body');
  const reopenedBody = reopenedBodies.at(-1)!;
  const reopenedThumbs = reopenedBody.querySelectorAll('img.cb-combo-thumb');
  assert.equal(reopenedThumbs.length, comboRowsBefore.length + sihuaRowsBefore.length);
  assert.ok(reopenedThumbs.every((img) => img.src.includes(encodeURIComponent('/divination-themes/skin-b/'))));
  destroyBoardModal(root as unknown as HTMLElement);
});
