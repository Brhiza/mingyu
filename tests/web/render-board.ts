import { registerHooks } from 'node:module';
import type { TestContext } from 'node:test';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

export function loadBrowserStyles(t: TestContext) {
  const hook = registerHooks({
    load(url, context, next) {
      if (new URL(url).pathname.endsWith('.css')) {
        return { format: 'module', source: '', shortCircuit: true };
      }
      return next(url, context);
    },
  });
  t.after(() => hook.deregister());
}

export async function renderBoard<P extends object>(Board: ComponentType<P>, props: P) {
  const { WorkspaceModalProvider } = await import('../../src/app/contexts/WorkspaceModalContext');
  return renderToStaticMarkup(createElement(WorkspaceModalProvider, null, createElement(Board, props)));
}
