import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test, { type TestContext } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { streamChat } from '../src/ai';
import { WorkspaceErrorBoundary } from '../src/app/components/WorkspaceErrorBoundary';
import { ChunkErrorBoundary } from '../src/app/components/WorkspaceSkeleton';
import {
  createStreamingChartReading,
  type ChartReadingFrame,
} from '../src/app/components/shared/useStreamingChartReading';
import {
  buildFortuneCacheKey, ensureFortunePrompt, getCachedFortuneResult, loadFortuneDataOnly,
  readCachedHomeFortunePreview,
} from '../src/app/hooks/fortune-cache';
import { closeWorkspacePortalModals, createModalBackDismiss } from '../src/app/hooks/useModalBackDismiss';
import {
  getModalBusSnapshot, openPlaceModalSession, openQuestionInspirationSession, openTermModalSession, subscribeModalBus,
} from '../src/app/modal-bus';

function setGlobal(t: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function modalHistory(t: TestContext) {
  const location = { href: 'https://example.test/home' };
  const entries: Array<{ href: string; state: unknown }> = [
    { href: 'https://example.test/tools', state: null },
    { href: location.href, state: { mingyuResultEntryId: 'entry' } },
  ];
  let index = entries.length - 1;
  let backCalls = 0;
  const history = {
    get state() { return entries[index]?.state; },
    pushState(state: unknown, _title: string, href: string) {
      entries.splice(++index, Infinity, { state, href });
      location.href = href;
    },
    replaceState(state: unknown, _title: string, href: string) {
      entries[index] = { state, href };
      location.href = href;
    },
    back() { backCalls++; },
  };
  const controller = createModalBackDismiss({ history, location } as unknown as Window);
  const unsubscribe = subscribeModalBus(controller.syncGuard);
  t.after(() => { unsubscribe(); closeWorkspacePortalModals(); });

  return {
    controller, history, location,
    backCalls: () => backCalls,
    pop() {
      assert.ok(index > 0);
      location.href = entries[--index]!.href;
      return controller.consumePopState();
    },
  };
}

test('浏览器每次返回只关闭顶层，且先按打开顺序弹出三个总线弹窗', (t) => {
  const { controller, history, pop, backCalls } = modalHistory(t);
  const closed: string[] = [];
  const cases = { id: 'cases', dismiss: () => closed.push('cases') };
  const editor = { id: 'editor', dismiss: () => closed.push('editor') };
  controller.setReactLayers([cases]);
  controller.setReactLayers([editor, cases]);
  openPlaceModalSession({ onClose: () => closed.push('place') });
  openQuestionInspirationSession({ onSelect() {} });
  openTermModalSession('太极');

  assert.deepEqual(history.state, { mingyuResultEntryId: 'entry', __mingyuModal: true });
  assert.equal(pop(), true);
  assert.equal(getModalBusSnapshot().term, null);
  assert.ok(getModalBusSnapshot().inspiration);
  assert.deepEqual(closed, []);
  assert.equal(pop(), true);
  assert.equal(getModalBusSnapshot().inspiration, null);
  assert.ok(getModalBusSnapshot().place);
  assert.equal(pop(), true);
  assert.deepEqual(closed, ['place']);
  assert.equal(pop(), true);
  assert.deepEqual(closed, ['place', 'editor']);
  assert.equal(pop(), true);
  assert.deepEqual(closed, ['place', 'editor', 'cases']);
  assert.deepEqual(history.state, { mingyuResultEntryId: 'entry' });
  assert.equal(pop(), false);
  assert.equal(backCalls(), 0);
});

test('关闭弹窗后跳转不会发起 history.back，已关闭的保护条目也不会拦截目标页返回', (t) => {
  const { controller, history, location, pop, backCalls } = modalHistory(t);
  controller.setReactLayers([{ id: 'settings', dismiss: () => assert.fail('弹窗已经关闭') }]);
  controller.parkGuard();
  history.pushState(null, '', 'https://example.test/connect');
  controller.setReactLayers([]);

  assert.equal(location.href, 'https://example.test/connect');
  assert.equal(backCalls(), 0);
  assert.equal(pop(), false);
  assert.equal(location.href, 'https://example.test/home');
  assert.deepEqual(history.state, { mingyuResultEntryId: 'entry', __mingyuModal: 'dismissed' });
  assert.equal(pop(), true);
  assert.equal(backCalls(), 1);
  assert.equal(pop(), false);
  assert.equal(location.href, 'https://example.test/tools');
});

test('路由清理关闭所有总线弹窗并通知出生地会话', (t) => {
  modalHistory(t);
  let placeClosed = 0;
  openTermModalSession('太极');
  openQuestionInspirationSession({ onSelect() {} });
  openPlaceModalSession({ onClose: () => placeClosed++ });
  closeWorkspacePortalModals();

  assert.deepEqual(getModalBusSnapshot(), { place: null, inspiration: null, term: null });
  assert.equal(placeClosed, 1);
});

test('两个错误边界都区分分片加载失败与运行时 TypeError，仅分片失败触发限频重载', (t) => {
  const storage = new Map<string, string>();
  let reloads = 0;
  setGlobal(t, 'window', {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    location: { reload: () => reloads++ },
  });
  const log = t.mock.method(console, 'error', () => {});
  const runtimeError = new TypeError('Cannot read properties of undefined');
  const chunkError = new TypeError('Failed to fetch dynamically imported module: /assets/stale.js');

  for (const error of [chunkError, runtimeError]) {
    const scoped = new ChunkErrorBoundary({ children: null, resetKey: 'settings', modal: true, onReset() {} });
    scoped.state = ChunkErrorBoundary.getDerivedStateFromError(error);
    scoped.componentDidCatch(error, { componentStack: '\n at SettingsModal' });

    const root = new WorkspaceErrorBoundary({ children: null });
    root.state = WorkspaceErrorBoundary.getDerivedStateFromError(error);
    root.componentDidCatch(error);

    const scopedHtml = renderToStaticMarkup(scoped.render());
    const rootHtml = renderToStaticMarkup(root.render());
    if (error === chunkError) {
      assert.match(scopedHtml, /页面模块未能顺利载入/);
      assert.match(rootHtml, /页面模块加载失败/);
      assert.match(scopedHtml, /刷新页面重试/);
      assert.equal(log.mock.callCount(), 0);
    } else {
      assert.match(scopedHtml, /弹窗运行出错/);
      assert.match(scopedHtml, /关闭弹窗/);
      assert.match(rootHtml, /页面运行出错/);
      assert.match(rootHtml, /Cannot read properties of undefined/);
      assert.equal(log.mock.callCount(), 2);
    }
    assert.equal(reloads, 1);
  }
});

function animationFrames(t: TestContext) {
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  setGlobal(t, 'requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  setGlobal(t, 'cancelAnimationFrame', (frameId: number) => frames.delete(frameId));
  return {
    frames,
    flush(now: number) {
      for (const [frameId, callback] of [...frames]) {
        frames.delete(frameId);
        callback(now);
      }
    },
  };
}

const config = { model: 'test', baseUrl: 'https://example.test', apiKey: '' };

test('200 个同步流分片只产生一帧，终态保留全部文本并取消排队帧', async (t) => {
  const { frames, flush } = animationFrames(t);
  const expected = Array.from({ length: 200 }, (_, i) => `${i}|`).join('');
  let finish!: () => void;
  const request: typeof streamChat = async (_config, _messages, onContent, _signal, _fetch, onReasoning) => {
    onReasoning?.('思考');
    for (let i = 0; i < 200; i++) onContent(`${i}|`);
    await new Promise<void>((resolve) => {
      finish = () => { onContent('结束'); resolve(); };
    });
    return { finishReason: 'stop', content: '', reasoning: undefined };
  };
  const events: ChartReadingFrame[] = [];
  const reading = createStreamingChartReading(request);
  const task = reading.run(config, [], (event) => events.push(event));
  assert.deepEqual(events, [{ phase: 'started' }]);
  assert.equal(frames.size, 1);
  flush(16);

  assert.deepEqual(events[1], { phase: 'streaming', channel: 'content', first: true, content: expected, reasoning: '思考' });
  finish();
  assert.equal(frames.size, 1);
  await task;
  assert.equal(frames.size, 0);
  assert.equal(events.filter(({ phase }) => phase === 'streaming').length, 1);
  assert.deepEqual(events.at(-1), { phase: 'completed', finishReason: 'stop', content: expected + '结束', reasoning: '思考' });
});

test('停止或失败时取消待发布的动画帧并保留已接收片段', async (t) => {
  const { frames } = animationFrames(t);
  const failure = new TypeError('model unavailable');
  const request: typeof streamChat = async (_config, _messages, onContent) => {
    onContent('部分答复');
    throw failure;
  };
  for (const stop of [true, false]) {
    const reading = createStreamingChartReading(request);
    const events: ChartReadingFrame[] = [];
    const task = reading.run(config, [], (event) => events.push(event));
    assert.equal(frames.size, 1);
    if (stop) reading.stop();
    await task;
    assert.equal(frames.size, 0);
    assert.deepEqual(events, [
      { phase: 'started' },
      stop ? { phase: 'stopped', content: '部分答复', reasoning: '' }
        : { phase: 'failed', error: failure, content: '部分答复', reasoning: '' },
    ]);
  }
});

test('首页轻量运势与完整运势预览一致，进入运势页仍能生成并缓存提示词', async () => {
  const query = { scope: 'daily' as const, year: 2038, month: 2, day: 9, selectedCase: null };
  const key = buildFortuneCacheKey(query);
  const preview = await loadFortuneDataOnly(query, { previewOnly: true });
  assert.equal(preview.promptText, '');
  assert.ok(preview.preview.headline);
  assert.equal(readCachedHomeFortunePreview(key), preview.preview);
  assert.equal(getCachedFortuneResult(key), null);
  assert.equal(await loadFortuneDataOnly(query, { previewOnly: true }), preview);

  const full = await ensureFortunePrompt(query);
  assert.ok(full.promptText.length > 20);
  assert.deepEqual(preview.preview, full.preview);
  assert.equal(getCachedFortuneResult(key), full);
});

test('冷首页在空闲回调中启动轻量计算，关闭预览会取消回调', async (t) => {
  let effect: (() => () => void) | undefined;
  const hooks = {
    useMemo: (compute: () => unknown) => compute(),
    useState: (initial: () => unknown) => [initial(), () => {}],
    useEffect: (callback: () => () => void) => { effect = callback; },
  };
  setGlobal(t, 'homeFortuneTestHooks', hooks);
  const reactStub = 'data:text/javascript,' + encodeURIComponent(
    'export const { useMemo, useState, useEffect } = globalThis.homeFortuneTestHooks;',
  );
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'react' && context.parentURL?.endsWith('/useHomeFortunePreview.ts')) {
        return { url: reactStub, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => hook.deregister());
  let idle: (() => void) | undefined;
  const cancelled: number[] = [];
  setGlobal(t, 'window', {
    requestIdleCallback(callback: () => void, options: IdleRequestOptions) {
      assert.equal(options.timeout, 1500);
      idle = callback;
      return 42;
    },
    cancelIdleCallback: (id: number) => cancelled.push(id),
  });

  const { useHomeFortunePreview } = await import('../src/app/hooks/useHomeFortunePreview');
  const now = new Date();
  const query = {
    scope: 'daily' as const,
    year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(), selectedCase: null,
  };
  const key = buildFortuneCacheKey(query);
  assert.equal(useHomeFortunePreview(null), null);
  const cleanup = effect!();
  assert.ok(idle);
  assert.equal(readCachedHomeFortunePreview(key), null);
  idle();
  const result = await loadFortuneDataOnly(query, { previewOnly: true });
  assert.equal(result.promptText, '');
  assert.equal(readCachedHomeFortunePreview(key), result.preview);
  cleanup();
  assert.deepEqual(cancelled, [42]);
});

test('工作台直接导入 Toaster', () => {
  const source = readFileSync(new URL('../src/app/WorkspaceApp.tsx', import.meta.url), 'utf8');
  assert.match(source, /import \{ Toaster \} from '\.\.\/components\/ui\/toast'/);
  assert.doesNotMatch(source, /from ['"]\.\.\/components\/ui['"]/);
});
