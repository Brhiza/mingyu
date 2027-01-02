import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { collectOfflineShellAssets } from '../../build/offline-manifest';
import { webManualChunks } from '../../build/chunking';
import {
  MAX_VECTOR_OPENINGS,
  MAX_VECTOR_ROOMS,
  type FloorPlanVectorPlan,
} from '../../src/app/components/fengshui/fengshui-store';
import {
  WorkspaceProvider,
  useOptionalWorkspace,
  useOptionalWorkspaceShell,
  useWorkspace,
  useWorkspaceChatState,
  useWorkspaceResult,
  useWorkspaceShell,
} from '../../src/app/contexts/WorkspaceContext';
import type { WorkspaceController } from '../../src/app/hooks/useWorkspaceController';
import { FloorPlanVectorLayer } from '../../src/app/components/fengshui/FloorPlanVectorLayer';
import { createHookRunner } from './react-harness';

function makeFullPlan(): FloorPlanVectorPlan {
  return {
    version: 1,
    source: 'sketch',
    aspectRatio: 4 / 3,
    outline: [{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 90 }, { x: 10, y: 90 }],
    rooms: Array.from({ length: MAX_VECTOR_ROOMS }, (_, i) => ({
      id: `r_${i + 1}`,
      kind: 'bedroom' as const,
      label: `房${i + 1}`,
      x: 10,
      y: 10,
      width: 10,
      height: 10,
    })),
    openings: Array.from({ length: MAX_VECTOR_OPENINGS }, (_, i) => ({
      id: `o_${i + 1}`,
      kind: 'window' as const,
      x1: 10,
      y1: 10,
      x2: 20,
      y2: 10,
    })),
  };
}

describe('fe-refactor regressions', () => {
  test('collectOfflineShellAssets includes PwaStatusBar and PortalModalsHost static closures without dynamic imports', () => {
    const manifest = {
      'index.html': {
        file: 'assets/index-1.js',
        css: ['assets/index-1.css'],
        imports: ['assets/vendor-react-1.js'],
        dynamicImports: ['assets/lazy-page-1.js'],
      },
      'assets/vendor-react-1.js': { file: 'assets/vendor-react-1.js' },
      'src/app/components/PwaStatusBar.tsx': {
        file: 'assets/PwaStatusBar-1.js',
        imports: ['assets/vendor-react-1.js', 'assets/shared-bar-1.js'],
        css: ['assets/shared-bar-1.css'],
      },
      'assets/shared-bar-1.js': { file: 'assets/shared-bar-1.js' },
      'src/app/components/PortalModalsHost.tsx': {
        file: 'assets/PortalModalsHost-1.js',
        imports: ['assets/vendor-react-1.js'],
        dynamicImports: ['assets/TermDetailModal-1.js'],
      },
      'assets/lazy-page-1.js': { file: 'assets/lazy-page-1.js' },
      'assets/TermDetailModal-1.js': { file: 'assets/TermDetailModal-1.js' },
    };

    const shell = collectOfflineShellAssets(manifest);
    assert.deepEqual(shell, [
      '/assets/index-1.js',
      '/assets/index-1.css',
      '/assets/vendor-react-1.js',
      '/assets/PwaStatusBar-1.js',
      '/assets/shared-bar-1.css',
      '/assets/shared-bar-1.js',
      '/assets/PortalModalsHost-1.js',
    ]);
    assert.throws(() => collectOfflineShellAssets({ 'index.html': manifest['index.html'] }));
  });

  test('webManualChunks groups only non-entry lucide icons into vendor-icons-lazy', () => {
    const entryId = '/app/src/main.tsx';
    const barrelId = '/app/node_modules/lucide-react/dist/esm/lucide-react.mjs';
    const homeIconId = '/app/node_modules/lucide-react/dist/esm/icons/home.mjs';
    const lazyIconId = '/app/node_modules/lucide-react/dist/esm/icons/sparkles.mjs';
    const directIconId = '/app/node_modules/lucide-react/dist/esm/icons/clock.mjs';
    const modules = new Map([
      [entryId, {
        isEntry: true,
        importers: [],
        importedIds: [barrelId, directIconId],
        ast: {
          body: [{
            type: 'ImportDeclaration',
            source: { value: 'lucide-react' },
            specifiers: [{ type: 'ImportSpecifier', imported: { name: 'House' } }],
          }],
        },
      }],
      [barrelId, {
        isEntry: false,
        importers: [entryId],
        importedIds: [homeIconId, lazyIconId],
        ast: {
          body: [
            {
              type: 'ExportNamedDeclaration',
              source: { value: './icons/home.mjs' },
              specifiers: [{ exported: { name: 'House' } }],
            },
            {
              type: 'ExportNamedDeclaration',
              source: { value: './icons/sparkles.mjs' },
              specifiers: [{ exported: { name: 'Sparkles' } }],
            },
          ],
        },
      }],
      [homeIconId, { isEntry: false, importers: [barrelId], importedIds: [] }],
      [lazyIconId, { isEntry: false, importers: [barrelId], importedIds: [] }],
      [directIconId, { isEntry: false, importers: [entryId], importedIds: [] }],
    ]);
    const meta = {
      getModuleIds: () => modules.keys(),
      getModuleInfo: (id: string) => modules.get(id) ?? null,
    };

    assert.equal(webManualChunks(homeIconId, meta), undefined);
    assert.equal(webManualChunks(directIconId, meta), undefined);
    assert.equal(webManualChunks(lazyIconId, meta), 'vendor-icons-lazy');
  });

  test('FloorPlanVectorLayer blocks overflow additions without silent slice truncation and notifies in Chinese', () => {
    const plan = makeFullPlan();
    const changes: FloorPlanVectorPlan[] = [];
    const limits: string[] = [];
    let toolDone = 0;

    const svgMock = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      setPointerCapture: () => {},
    };
    const runner = createHookRunner();
    const renderLayer = (tool: 'window' | 'drawRoom') => runner.render(() =>
      FloorPlanVectorLayer({
        plan,
        geometry: null,
        tool,
        selectedId: null,
        onSelectId: () => {},
        onChangePlan: (next) => changes.push(next),
        onToolDone: () => { toolDone += 1; },
        onLimitReached: (message) => limits.push(message),
      }),
    ) as React.ReactElement<{
      ref: { current: unknown };
      onPointerDown: (e: unknown) => void;
      onPointerMove: (e: unknown) => void;
      onPointerUp: (e: unknown) => void;
    }>;

    // Attach mock SVG node to component's svgRef before triggering pointer events (React 19 puts ref on props).
    renderLayer('window').props.ref.current = svgMock;
    renderLayer('window').props.onPointerDown({
      clientX: 40,
      clientY: 40,
      pointerId: 1,
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    assert.equal(changes.length, 0);
    assert.equal(toolDone, 1);
    assert.match(limits[0] ?? '', /最多可添加 32 处门窗/);

    // Freehand draw a 25th room from (10,10) to (50,50) and release.
    renderLayer('drawRoom').props.onPointerDown({
      clientX: 10,
      clientY: 10,
      pointerId: 2,
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    renderLayer('drawRoom').props.onPointerMove({
      clientX: 50,
      clientY: 50,
      pointerId: 2,
    });
    renderLayer('drawRoom').props.onPointerUp({
      clientX: 50,
      clientY: 50,
      pointerId: 2,
    });
    assert.equal(changes.length, 0);
    assert.equal(toolDone, 2);
    assert.match(limits[1] ?? '', /最多可添加 24 个房间/);
    runner.dispose();
  });

  test('WorkspaceProvider keeps shell and result slices strictly equal while chat updates and preserves useWorkspace compat', () => {
    const baseController = {
      appearance: { id: 'appearance' },
      route: { id: 'route' },
      casesStore: { id: 'casesStore' },
      dialogs: { id: 'dialogs' },
      chat: { id: 'chat-1' },
      resultState: { id: 'resultState' },
      selection: { id: 'selection' },
      navigation: { id: 'navigation' },
      results: { id: 'results' },
      browser: { id: 'browser' },
      execution: { id: 'execution' },
      history: { id: 'history' },
      agent: { id: 'agent' },
      openNewCase: () => {},
      closeModalAndNavigate: () => {},
    } as unknown as WorkspaceController;

    const extractProviderValues = (node: unknown, out: unknown[] = []): unknown[] => {
      if (node && typeof node === 'object' && 'props' in node) {
        const props = (node as { props: { value?: unknown; children?: unknown } }).props;
        if ('value' in props) out.push(props.value);
        extractProviderValues(props.children, out);
      }
      return out;
    };

    const runner = createHookRunner();
    const values1 = extractProviderValues(runner.render(() =>
      WorkspaceProvider({ value: baseController, children: null }),
    ));
    const values2 = extractProviderValues(runner.render(() =>
      WorkspaceProvider({ value: { ...baseController, chat: { id: 'chat-2' } } as unknown as WorkspaceController, children: null }),
    ));
    assert.equal(values1.length, 3);
    assert.equal(values2.length, 3);
    assert.equal(values1[0], values2[0], 'shell slice should stay referentially equal on chat updates');
    assert.equal(values1[1], values2[1], 'result slice should stay referentially equal on chat updates');
    assert.notEqual(values1[2], values2[2], 'chat slice should update');
    runner.dispose();

    let compatValue: WorkspaceController | null = null;
    renderToStaticMarkup(React.createElement(WorkspaceProvider, {
      value: baseController,
      children: React.createElement(() => {
        compatValue = useWorkspace();
        return null;
      }),
    }));
    renderToStaticMarkup(React.createElement(() => {
      assert.equal(useOptionalWorkspace(), null);
      assert.equal(useOptionalWorkspaceShell(), null);
      return null;
    }));
    assert.equal((compatValue as WorkspaceController | null)?.chat.id, 'chat-1');
    assert.equal((compatValue as WorkspaceController | null)?.route.id, 'route');
    assert.equal((compatValue as WorkspaceController | null)?.casesStore.id, 'casesStore');
    assert.equal((compatValue as WorkspaceController | null)?.dialogs.id, 'dialogs');
    assert.equal((compatValue as WorkspaceController | null)?.resultState.id, 'resultState');
    assert.equal((compatValue as WorkspaceController | null)?.appearance.id, 'appearance');
    void useWorkspaceShell;
    void useWorkspaceResult;
    void useWorkspaceChatState;
  });

  test('dialogs without unconditional DialogDescription suppress missing-description warnings explicitly', () => {
    const mustHaveUndefined = [
      'src/app/components/ChatPage.tsx',
      'src/app/components/boards/shared/BoardDetailCollector.tsx',
      'src/app/components/boards/shared/BoardPrimitives.tsx',
      'src/app/components/fengshui/FengShuiWorkbench.tsx',
      'src/app/components/result/ResultHecanConfigBar.tsx',
      'src/app/components/result/ResultReadingSchools.tsx',
      'src/app/components/result/ResultReport.tsx',
      'src/app/components/shared/PageSchoolSettingsButton.tsx',
      'src/app/views/UtilitiesView.tsx',
    ];
    for (const relPath of mustHaveUndefined) {
      const content = readFileSync(new URL(`../../${relPath}`, import.meta.url), 'utf8');
      assert.match(content, /<DialogContent[^>]*aria-describedby=\{undefined\}/, `${relPath} should pass aria-describedby={undefined}`);
    }
    const termModal = readFileSync(new URL('../../src/app/components/TermDetailModal.tsx', import.meta.url), 'utf8');
    assert.match(termModal, /!\s*subtitle\s*\?\s*\{\s*'aria-describedby':\s*undefined\s*\}\s*:\s*\{\s*\}/);
    const fortuneDialog = readFileSync(new URL('../../src/app/components/fortune/FortuneDetailsDialog.tsx', import.meta.url), 'utf8');
    assert.match(fortuneDialog, /<DialogDescription>/);
    assert.doesNotMatch(fortuneDialog, /aria-describedby=\{undefined\}/);
  });
});
