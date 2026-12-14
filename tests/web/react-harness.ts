import React from 'react';
import assert from 'node:assert/strict';
import { registerHooks, type LoadHookSync } from 'node:module';
import type { TestContext } from 'node:test';
import { setGlobal } from '../fixtures/browser';

const loadWithoutCss: LoadHookSync = (url, context, next) =>
  url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context);

export function ignoreComponentCss(t: TestContext) {
  const hook = registerHooks({ load: loadWithoutCss });
  t.after(() => hook.deregister());
}

let mockId = 0;

export function mockImports(t: TestContext, modules: Record<string, Record<string, object>>) {
  // Each registration needs a fresh module URL, even when a test mounts the same view twice.
  const registry = `test-imports-${mockId++}`;
  setGlobal(t, registry, modules);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      const file = context.parentURL?.split('/').at(-1) ?? '';
      const parent = Object.hasOwn(modules, file) ? file : file.split('?')[0];
      const replacement = modules[parent]?.[specifier];
      if (!replacement) return next(specifier, context);
      const path = [registry, parent, specifier].map((part) => `[${JSON.stringify(part)}]`).join('');
      const source = Object.keys(replacement).map((key) => `export const ${key} = globalThis${path}.${key};`).join('\n');
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    },
    load: loadWithoutCss,
  });
  t.after(() => hook.deregister());
}

type Props = Record<string, any>;

export function findProps(tree: unknown, match: (props: Props, type?: unknown) => boolean): Props | undefined {
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, match);
      if (found) return found;
    }
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const { props, type } = tree as { props: Props; type: unknown };
    return match(props, type) ? props : findProps(props.children, match);
  }
}

export function hookHarness(t?: TestContext) {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const cleanups = new Map<number, () => void>();
  let cursor = 0;
  const equal = (previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined) =>
    previous && next && previous.length === next.length && next.every((item, index) => Object.is(item, previous[index]));
  const useMemo = <T>(factory: () => T, deps?: readonly unknown[]) => {
    const slot = cursor++;
    const entry = slots[slot] as { value: T; deps?: readonly unknown[] } | undefined;
    if (entry && equal(entry.deps, deps)) return entry.value;
    const value = factory();
    slots[slot] = { value, deps };
    return value;
  };
  const useEffect = (run: () => void | (() => void), deps?: readonly unknown[]) => {
    const slot = cursor++;
    if (equal(slots[slot] as readonly unknown[] | undefined, deps)) return;
    slots[slot] = deps;
    effects.push(() => {
      cleanups.get(slot)?.();
      const cleanup = run();
      if (cleanup) cleanups.set(slot, cleanup);
      else cleanups.delete(slot);
    });
  };
  const dispose = () => {
    for (const cleanup of cleanups.values()) cleanup();
    cleanups.clear();
    slots.length = 0;
    effects.length = 0;
  };
  t?.after(dispose);
  return {
    hooks: {
      useMemo, useEffect, useLayoutEffect: useEffect,
      useCallback: <T>(fn: T, deps?: readonly unknown[]) => useMemo(() => fn, deps),
      useRef: <T>(current: T) => useMemo(() => ({ current }), []),
      useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
      useId: () => 'test-id-' + cursor++,
      useImperativeHandle<T>(ref: { current: T } | null, make: () => T) { if (ref) ref.current = make(); },
      useState<T>(initial: T | (() => T)) {
        const slot = cursor++;
        if (!Object.hasOwn(slots, slot)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
        return [slots[slot] as T, (value: T | ((previous: T) => T)) => {
          slots[slot] = typeof value === 'function' ? (value as (previous: T) => T)(slots[slot] as T) : value;
        }];
      },
    },
    render<T>(component: () => T) {
      cursor = 0;
      const tree = component();
      for (const run of effects.splice(0)) run();
      return tree;
    },
    dispose,
  };
}

export function click(tree: unknown, label: string) {
  const button = findProps(tree, (props) =>
    typeof props.onClick === 'function' &&
    (props.children === label || Boolean(findProps(props.children, (child) => child.children === label))));
  assert.ok(button, `missing button ${label}`);
  (button.onClick as () => void)();
}

export function mockReact(t: TestContext, ...files: string[]) {
  const { hooks, render, dispose } = hookHarness(t);
  const react = {
    ...hooks,
    forwardRef: (render: unknown) => ({ render }),
    lazy: () => () => null,
    Suspense: () => null,
  };
  mockImports(t, Object.fromEntries(files.map((file) => [file, { react }])));
  return { render, reset: dispose };
}

// Already-imported components read React's dispatcher instead of the module mock.
export function createHookRunner(modalActions: object = { close() {} }) {
  const { hooks, render, dispose } = hookHarness();
  const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  return {
    render<T>(component: () => T) {
      const previous = dispatcher.H;
      dispatcher.H = { ...hooks, useContext: () => modalActions };
      try {
        return render(component);
      } finally {
        dispatcher.H = previous;
      }
    },
    dispose,
  };
}
