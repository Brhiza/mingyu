import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { initScrollFadeFallback, syncElementScrollFade } from '../../src/lib/scroll-fade-fallback';

function createMockElement(opts: {
  classes: string[];
  scrollTop?: number;
  scrollHeight?: number;
  clientHeight?: number;
  scrollLeft?: number;
  scrollWidth?: number;
  clientWidth?: number;
}) {
  const classSet = new Set(opts.classes);
  const el = {
    scrollTop: opts.scrollTop ?? 0,
    scrollHeight: opts.scrollHeight ?? 100,
    clientHeight: opts.clientHeight ?? 100,
    scrollLeft: opts.scrollLeft ?? 0,
    scrollWidth: opts.scrollWidth ?? 100,
    clientWidth: opts.clientWidth ?? 100,
    classList: {
      contains: (cls: string) => classSet.has(cls),
      add: (cls: string) => { classSet.add(cls); },
      remove: (...classes: string[]) => { classes.forEach((cls) => classSet.delete(cls)); },
      toggle: (cls: string, force?: boolean) => {
        if (force === undefined) {
          if (classSet.has(cls)) classSet.delete(cls);
          else classSet.add(cls);
          return classSet.has(cls);
        }
        if (force) classSet.add(cls);
        else classSet.delete(cls);
        return force;
      },
    },
    matches: (selector: string) => selector.split(',').some((s) => classSet.has(s.trim().replace(/^\./, ''))),
  };
  return el as unknown as HTMLElement & {
    scrollTop: number;
    scrollHeight: number;
    clientHeight: number;
    scrollLeft: number;
    scrollWidth: number;
    clientWidth: number;
    classList: { contains: (cls: string) => boolean };
  };
}

test('支持原生 animation-timeline: scroll() 时跳过 JS 监听注册', () => {
  let listenerCount = 0;
  const mockWin = {
    CSS: { supports: (prop: string, val: string) => prop === 'animation-timeline' && val === 'scroll()' },
    addEventListener: () => { listenerCount++; },
    removeEventListener: () => {},
  } as unknown as Window;
  const mockDoc = {
    addEventListener: () => { listenerCount++; },
    removeEventListener: () => {},
    querySelectorAll: () => [],
  } as unknown as Document;

  const dispose = initScrollFadeFallback(mockWin, mockDoc);
  assert.equal(listenerCount, 0);
  dispose();
});

test('纵向与横向滚动容器在不同滚动位置下正确切换 is-fade-start 与 is-fade-end', () => {
  // 1. 未溢出：两端都不渐隐
  const yNoOverflow = createMockElement({ classes: ['ws-scroll-fade-y'], scrollHeight: 200, clientHeight: 200 });
  syncElementScrollFade(yNoOverflow);
  assert.equal(yNoOverflow.classList.contains('is-fade-start'), false);
  assert.equal(yNoOverflow.classList.contains('is-fade-end'), false);

  // 2. 纵向顶部：仅底部渐隐
  const yScrolled = createMockElement({ classes: ['ws-scroll-fade-y'], scrollTop: 0, scrollHeight: 500, clientHeight: 200 });
  syncElementScrollFade(yScrolled);
  assert.equal(yScrolled.classList.contains('is-fade-start'), false);
  assert.equal(yScrolled.classList.contains('is-fade-end'), true);

  // 3. 纵向中间：上下双向渐隐
  yScrolled.scrollTop = 120;
  syncElementScrollFade(yScrolled);
  assert.equal(yScrolled.classList.contains('is-fade-start'), true);
  assert.equal(yScrolled.classList.contains('is-fade-end'), true);

  // 4. 纵向底端：仅顶部渐隐
  yScrolled.scrollTop = 300;
  syncElementScrollFade(yScrolled);
  assert.equal(yScrolled.classList.contains('is-fade-start'), true);
  assert.equal(yScrolled.classList.contains('is-fade-end'), false);

  // 5. 横向中间与最右端
  const xScrolled = createMockElement({ classes: ['ws-scroll-fade-x'], scrollLeft: 40, scrollWidth: 400, clientWidth: 160 });
  syncElementScrollFade(xScrolled);
  assert.equal(xScrolled.classList.contains('is-fade-start'), true);
  assert.equal(xScrolled.classList.contains('is-fade-end'), true);

  xScrolled.scrollLeft = 240;
  syncElementScrollFade(xScrolled);
  assert.equal(xScrolled.classList.contains('is-fade-start'), true);
  assert.equal(xScrolled.classList.contains('is-fade-end'), false);
});

test('不支持 scroll() 时间轴时 initScrollFadeFallback 会同步初始状态并监听滚动与释放', () => {
  const OriginalElement = globalThis.Element;
  class MockElement {}
  Object.defineProperty(globalThis, 'Element', { value: MockElement, configurable: true, writable: true });
  try {
    const el = createMockElement({ classes: ['ws-scroll-fade-y'], scrollTop: 0, scrollHeight: 400, clientHeight: 160 });
    Object.setPrototypeOf(el, MockElement.prototype);
    const listeners = new Map<string, Set<(e: Event) => void>>();
    const mockWin = {
      CSS: { supports: () => false },
      requestAnimationFrame: (cb: FrameRequestCallback) => { cb(0); return 1; },
      cancelAnimationFrame: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as Window;
    const mockDoc = {
      body: null,
      querySelectorAll: () => [el],
      addEventListener: (type: string, fn: (e: Event) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: (e: Event) => void) => {
        listeners.get(type)?.delete(fn);
      },
    } as unknown as Document;

    const dispose = initScrollFadeFallback(mockWin, mockDoc);
    assert.equal(el.classList.contains('is-fade-start'), false);
    assert.equal(el.classList.contains('is-fade-end'), true);

    el.scrollTop = 100;
    for (const fn of listeners.get('scroll') ?? []) {
      fn({ target: el } as unknown as Event);
    }
    assert.equal(el.classList.contains('is-fade-start'), true);
    assert.equal(el.classList.contains('is-fade-end'), true);

    dispose();
    assert.equal(listeners.get('scroll')?.size ?? 0, 0);
  } finally {
    if (OriginalElement) {
      Object.defineProperty(globalThis, 'Element', { value: OriginalElement, configurable: true, writable: true });
    } else {
      Reflect.deleteProperty(globalThis, 'Element');
    }
  }
});

test('滚动边缘渐隐样式需包在 @supports (animation-timeline: scroll()) 内并显式声明非零 duration 与标准 mask-image', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8');
  assert.match(css, /@supports \(animation-timeline:\s*scroll\(\)\)/);
  assert.match(css, /animation-duration:\s*1s,\s*1s;/);
  assert.match(css, /mask-image:\s*linear-gradient\(/);
  assert.doesNotMatch(css, /no-clip subtract/);
});
