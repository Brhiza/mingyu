import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import React, { type ReactElement } from 'react';
import { ChartAiReadingPanel } from '../../src/app/components/shared/ChartAiReadingPanel';
import { SingleChartAiPanel } from '../../src/app/components/SingleChartAiPanel';

type Props = Record<string, any>;
function findProps(tree: unknown, match: (props: Props) => boolean): Props | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, match);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const props = tree.props as Props;
    return match(props) ? props : findProps(props.children, match);
  }
}

function hookState() {
  const slots: any[] = [];
  const pending: Array<() => void> = [];
  const cleanups = new Map<number, () => void>();
  let cursor = 0;
  function useMemo<T>(fn: () => T, deps?: readonly unknown[]) {
    const index = cursor++;
    const previous = slots[index];
    if (previous && deps && deps.length === previous.deps?.length &&
        deps.every((dep, i) => Object.is(dep, previous.deps[i]))) return previous.value as T;
    const value = fn();
    slots[index] = { deps, value };
    return value;
  }
  function useEffect(effect: () => (() => void) | void, deps?: readonly unknown[]) {
    const index = cursor;
    useMemo(() => pending.push(() => {
      cleanups.get(index)?.();
      const dispose = effect();
      if (dispose) cleanups.set(index, dispose);
      else cleanups.delete(index);
    }), deps);
  }

  const modalActions = { close() {} };
  const hooks = {
    useContext: () => modalActions,
    useEffect, useLayoutEffect: useEffect, useMemo,
    useCallback: <T>(fn: T, deps?: readonly unknown[]) => useMemo(() => fn, deps),
    useRef: <T>(current: T) => useMemo(() => ({ current }), []),
    useState<T>(initial: T | (() => T)) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
      return [slots[index], (next: T | ((current: T) => T)) => {
        slots[index] = typeof next === 'function' ? (next as (current: T) => T)(slots[index]) : next;
      }];
    },
    useSyncExternalStore: (_: unknown, getSnapshot: () => unknown) => getSnapshot(),
  };
  const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  return {
    render<T>(component: () => T) {
      cursor = 0;
      const previous = dispatcher.H;
      dispatcher.H = hooks;
      try {
        const tree = component();
        for (const run of pending.splice(0)) run();
        return tree;
      } finally {
        dispatcher.H = previous;
      }
    },
    dispose() {
      for (const cleanup of cleanups.values()) cleanup();
      slots.length = 0;
      cleanups.clear();
    },
  };
}

export function mountSingleReading(t: TestContext, prompt: string) {
  const parent = hookState();
  const panel = hookState();
  const dispose = () => { panel.dispose(); parent.dispose(); };
  t.after(dispose);
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    const descriptors = Object.getOwnPropertyDescriptors(globalThis);
    globalThis.requestAnimationFrame = () => 1;
    globalThis.cancelAnimationFrame = () => {};
    t.after(() => {
      for (const key of ['requestAnimationFrame', 'cancelAnimationFrame']) {
        if (descriptors[key]) Object.defineProperty(globalThis, key, descriptors[key]);
        else Reflect.deleteProperty(globalThis, key);
      }
    });
  }
  const view = () => {
    const element = parent.render(() => SingleChartAiPanel({
      prompt, method: 'bazi', onConfigure() {},
    })) as ReactElement<Parameters<typeof ChartAiReadingPanel>[0]>;
    assert.equal(element.type, ChartAiReadingPanel);
    return panel.render(() => ChartAiReadingPanel(element.props));
  };
  const button = (id: string) => {
    const props = findProps(view(), (props) => props.id === id);
    assert.ok(props && typeof props.onClick === 'function', id);
    assert.ok(!props.disabled, id);
    props.onClick();
  };
  return {
    dispose, view,
    start: () => button('ai-start'),
    stop() {
      const composer = findProps(view(), (props) => props.stopId === 'ai-stop');
      assert.ok(composer && composer.streaming && typeof composer.onStop === 'function', 'ai-stop');
      composer.onStop();
    },
    ask(question: string) {
      const composer = () => findProps(view(), (props) => props.inputId === 'ai-question')!;
      composer().onChange(question);
      const ready = composer();
      assert.equal(ready.sendDisabled, false);
      ready.onSend();
    },
    export() {
      const action = findProps(view(), ({ children, onClick }) => children === '导出' && typeof onClick === 'function');
      assert.ok(action);
      action.onClick();
    },
    status: () => findProps(view(), ({ id }) => id === 'ai-status')?.children,
  };
}
