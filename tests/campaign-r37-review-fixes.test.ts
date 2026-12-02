import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { calculate } from '../src/core';
import { generateQimen } from '../src/systems/qimen/chart';
import { ELDER_FUTHARK_RUNES } from '../src/systems/runes';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  });
}

class MiniHtmlElement extends EventTarget {
  className = '';
  textContent = '';
  type = '';
  children: MiniHtmlElement[] = [];
  parentElement?: MiniHtmlElement;
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly style = { setProperty() {} };
  readonly classList = {
    contains: (name: string) => this.className.split(/\s+/).includes(name),
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const n of names) set.add(n);
      this.className = [...set].join(' ');
    },
    remove: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const n of names) set.delete(n);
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
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  appendChild(child: MiniHtmlElement | string) {
    if (typeof child === 'string') return child;
    if (child.parentElement) child.parentElement.children = child.parentElement.children.filter((c) => c !== child);
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...nodes: Array<MiniHtmlElement | string>) {
    for (const node of nodes) this.appendChild(node);
  }
  replaceChildren(...nodes: Array<MiniHtmlElement | string>) {
    this.children = [];
    this.append(...nodes);
  }
  collectText(): string {
    return [this.textContent, ...this.children.map((child) => child.collectText())].filter(Boolean).join('\n');
  }
}

test('R37-1: 卢恩手工选牌对调位置时同时保留双方正逆位，不可逆卢恩保持正向', async (t) => {
  const hook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());

  const { applyManualRuneSelection } = await import('../src/app/components/divination/CardDrawStudio');
  const fehu = ELDER_FUTHARK_RUNES.find((r) => r.id === 'fehu')!;
  const ansuz = ELDER_FUTHARK_RUNES.find((r) => r.id === 'ansuz')!;
  const uruz = ELDER_FUTHARK_RUNES.find((r) => r.id === 'uruz')!;
  const gebo = ELDER_FUTHARK_RUNES.find((r) => r.id === 'gebo')!;

  const initial = [
    { id: ansuz.number, name: ansuz.nameOldNorse, runeId: ansuz.id, symbol: ansuz.symbol, reversible: ansuz.reversible, reversed: false },
    { id: fehu.number, name: fehu.nameOldNorse, runeId: fehu.id, symbol: fehu.symbol, reversible: fehu.reversible, reversed: true },
    { id: uruz.number, name: uruz.nameOldNorse, runeId: uruz.id, symbol: uruz.symbol, reversible: uruz.reversible, reversed: false },
  ];

  // 把 1 号槽位从 Ansuz（正位）换成已在 2 号槽位的 Fehu（逆位）：两者对调且均保留原有正逆位
  const swapped = applyManualRuneSelection(initial, 0, {
    id: fehu.number,
    name: fehu.nameOldNorse,
    runeId: fehu.id,
    symbol: fehu.symbol,
    reversible: fehu.reversible,
  });
  assert.equal(swapped[0]!.runeId, 'fehu');
  assert.equal(swapped[0]!.reversed, true);
  assert.equal(swapped[1]!.runeId, 'ansuz');
  assert.equal(swapped[1]!.reversed, false);

  // 把 3 号槽位换成无逆位卢恩 Gebo，再与其他逆位槽对调，各自遵守可逆约束
  const withGebo = applyManualRuneSelection(swapped, 2, {
    id: gebo.number,
    name: gebo.nameOldNorse,
    runeId: gebo.id,
    symbol: gebo.symbol,
    reversible: gebo.reversible,
  });
  assert.equal(withGebo[2]!.runeId, 'gebo');
  assert.equal(withGebo[2]!.reversed, false);

  const swappedWithGebo = applyManualRuneSelection(withGebo, 2, {
    id: fehu.number,
    name: fehu.nameOldNorse,
    runeId: fehu.id,
    symbol: fehu.symbol,
    reversible: fehu.reversible,
  });
  assert.equal(swappedWithGebo[2]!.runeId, 'fehu');
  assert.equal(swappedWithGebo[2]!.reversed, true);
  assert.equal(swappedWithGebo[0]!.runeId, 'gebo');
  assert.equal(swappedWithGebo[0]!.reversed, false);
});

test('R37-2: 奇门置闰与拆补在历法改革前非东八区时区按混合历史历日期计算节气定局', () => {
  const zhirun = generateQimen(
    new Date('1500-05-05T03:00:00Z'),
    'zhuanpan',
    'hour',
    'zhirun',
    undefined,
    540,
    undefined,
    { evidence: false, seasonality: false },
  );
  assert.equal(zhirun.juShu, 7);

  const chaibu = generateQimen(
    new Date('1500-05-05T03:00:00Z'),
    'zhuanpan',
    'hour',
    'chaibu',
    undefined,
    540,
    undefined,
    { evidence: false, seasonality: false },
  );
  assert.equal(chaibu.juShu, 7);

  const modernUtcPlus9 = generateQimen(
    new Date('2024-06-21T16:00:00Z'),
    'zhuanpan',
    'hour',
    'zhirun',
    undefined,
    540,
    undefined,
    { evidence: false, seasonality: false },
  );
  assert.equal(modernUtcPlus9.isYangDun, false);
  assert.equal(modernUtcPlus9.juShu, 3);
});

test('R37-3: 人类图出生前参考时刻在生命回归卡片中显示出生前说明并省略空接通通道', async (t) => {
  setGlobal(t, 'HTMLButtonElement', MiniHtmlElement);
  setGlobal(t, 'document', {
    createElement: (tag: string) => new MiniHtmlElement(tag),
    createElementNS: (_ns: string, tag: string) => new MiniHtmlElement(tag),
  });

  const { renderHumanDesignBoard } = await import('../src/web-boards/human-design-board');
  const birth = { year: 1995, month: 3, day: 15, hour: 10, minute: 30, second: 0, timezone: 8, latitude: 39.9, longitude: 116.4 };

  const preBirth = await calculate('human-design', {
    question: '出生前生命回归面板测试',
    birth,
    referenceTime: '1994-06-01T00:00:00Z',
  });
  const preHost = new MiniHtmlElement('div');
  assert.equal(renderHumanDesignBoard(preHost as unknown as HTMLElement, preBirth.data), true);
  const preText = preHost.collectText();
  assert.ok(preText.includes('参考时刻早于出生，尚无个人太阳回归'));
  assert.equal(preText.includes('窗口内无精确交会'), false);
  assert.equal(preText.includes('流年接通通道'), false);

  const postBirth = await calculate('human-design', {
    question: '出生后生命回归面板测试',
    birth,
    referenceTime: '2025-06-01T00:00:00Z',
  });
  const postHost = new MiniHtmlElement('div');
  assert.equal(renderHumanDesignBoard(postHost as unknown as HTMLElement, postBirth.data), true);
  const postText = postHost.collectText();
  assert.ok(postText.includes('流年核心闸门'));
  assert.ok(postText.includes('流年接通通道'));
});
