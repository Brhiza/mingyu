import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { findProps, hookHarness, mockImports } from './react-harness';
import { setGlobal } from '../fixtures/browser';
import { floorPlanPointerHandlers, releaseFloorPlanDrag, type DragTarget } from '../../src/app/components/fengshui/floor-plan-layout';
import { createDefaultHouseProfile, type FloorPlanConfig } from '../../src/web/workspace/fengshui-store';
import type { WorkbenchSnapshot } from '../../src/app/components/fengshui/fengshui-engine';

function relativeLuminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((value) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function collectBy(tree: unknown, match: (props: Record<string, any>) => boolean, out: Array<Record<string, any>> = []) {
  if (Array.isArray(tree)) {
    for (const child of tree) collectBy(child, match, out);
  } else if (tree && typeof tree === 'object' && 'props' in tree) {
    const { props } = tree as { props: Record<string, any> };
    if (match(props)) out.push(props);
    collectBy(props.children, match, out);
  }
  return out;
}

describe('Round 8 frontend & UX regressions', () => {
  test('floorPlanPointerHandlers cancels without committing, clears lock on lost capture, and falls back to window listeners', (t) => {
    const winTarget = new EventTarget();
    const activeListeners = new Map<string, number>();
    const trackedWindow = {
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        activeListeners.set(type, (activeListeners.get(type) ?? 0) + 1);
        winTarget.addEventListener(type, listener);
      },
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        activeListeners.set(type, Math.max(0, (activeListeners.get(type) ?? 0) - 1));
        winTarget.removeEventListener(type, listener);
      },
      dispatchEvent: (event: Event) => winTarget.dispatchEvent(event),
    };
    setGlobal(t, 'window', trackedWindow);

    const dragging: { current: DragTarget | null } = { current: null };
    const moves: Array<[number, number]> = [];
    const commits: Array<[number, number]> = [];
    let cancels = 0;

    const handlers = floorPlanPointerHandlers<HTMLElement>(
      dragging,
      'm1',
      (x, y) => moves.push([x, y]),
      false,
      (x, y) => commits.push([x, y]),
      () => { cancels += 1; },
    );

    const mkEvent = (pointerId: number, clientX: number, clientY: number, captureThrows = false) => ({
      pointerId,
      clientX,
      clientY,
      preventDefault() {},
      stopPropagation() {},
      currentTarget: {
        setPointerCapture() {
          if (captureThrows) throw new Error('pointer already cancelled');
        },
      },
    }) as any;

    // 1. pointercancel must roll back without calling onCommit and release drag lock
    handlers.onPointerDown!(mkEvent(1, 120, 140));
    handlers.onPointerMove!(mkEvent(1, 180, 200));
    handlers.onPointerCancel!(mkEvent(1, 0, 0));
    assert.deepEqual(commits, []);
    assert.equal(cancels, 1);
    assert.equal(dragging.current, null);

    // 2. lostpointercapture must also cancel instead of committing
    handlers.onPointerDown!(mkEvent(2, 100, 100));
    handlers.onLostPointerCapture!(mkEvent(2, 0, 0));
    assert.deepEqual(commits, []);
    assert.equal(cancels, 2);
    assert.equal(dragging.current, null);

    // 3. normal pointerup commits and releases lock
    handlers.onPointerDown!(mkEvent(3, 50, 60));
    handlers.onPointerMove!(mkEvent(3, 75, 90));
    handlers.onPointerUp!(mkEvent(3, 80, 95));
    assert.deepEqual(commits, [[80, 95]]);
    assert.equal(dragging.current, null);

    // 4. when setPointerCapture throws, window listeners complete commit and detach cleanly
    handlers.onPointerDown!(mkEvent(4, 10, 20, true));
    assert.equal(activeListeners.get('pointermove'), 1);
    assert.equal(activeListeners.get('pointerup'), 1);
    assert.equal(activeListeners.get('pointercancel'), 1);
    winTarget.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: 4, clientX: 33, clientY: 44 }));
    winTarget.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 4, clientX: 55, clientY: 66 }));
    assert.deepEqual(moves.at(-1), [33, 44]);
    assert.deepEqual(commits.at(-1), [55, 66]);
    assert.equal(dragging.current, null);
    assert.equal(activeListeners.get('pointermove'), 0);
    assert.equal(activeListeners.get('pointerup'), 0);
    assert.equal(activeListeners.get('pointercancel'), 0);

    // 5. releaseFloorPlanDrag unblocks drag and cleans fallback window listeners on unmount
    handlers.onPointerDown!(mkEvent(5, 10, 20, true));
    assert.equal(activeListeners.get('pointerup'), 1);
    releaseFloorPlanDrag(dragging);
    assert.equal(dragging.current, null);
    assert.equal(activeListeners.get('pointermove'), 0);
    assert.equal(activeListeners.get('pointerup'), 0);
    assert.equal(activeListeners.get('pointercancel'), 0);
  });

  test('FloorPlanOverlayTab resets isRecognizing when profile/image changes mid-recognition and rolls back on pointercancel', async (t) => {
    const winTarget = new EventTarget();
    setGlobal(t, 'window', winTarget);
    const pendingVision = Promise.withResolvers<{ patch?: Partial<FloorPlanConfig>; message: string } | null>();
    const [fengshuiStore, floorPlanImages, overlayActions] = await Promise.all([
      import('../../src/app/components/fengshui/fengshui-store'),
      import('../../src/app/components/fengshui/floor-plan-images'),
      import('../../src/app/components/fengshui/floor-plan-overlay-actions'),
    ]);
    const { hooks, render, dispose } = hookHarness(t);
    const react = {
      ...hooks,
      forwardRef: (fn: unknown) => ({ render: fn }),
      lazy: () => () => null,
      Suspense: () => null,
    };
    const showImageImpl: typeof floorPlanImages.showFloorPlanImage = async (_blob, imageId, isCurrent, showImage) => {
      if (isCurrent()) showImage(`blob:${imageId ?? 'default'}`);
    };
    mockImports(t, {
      'FloorPlanOverlayTab.tsx': {
        react,
        './fengshui-store': {
          ...fengshuiStore,
          loadFloorPlanImageBlob: async () => new Blob(['fake'], { type: 'image/png' }),
        },
        './floor-plan-images': {
          ...floorPlanImages,
          showFloorPlanImage: showImageImpl,
        },
        './floor-plan-overlay-actions': {
          ...overlayActions,
          computeFloorPlanOverlayDerived: () => ({
            palaceByDir: new Map(),
            markerReports: [],
            markerReportMap: new Map(),
            geometryReport: null,
            annualSha: null,
            promptText: '',
          }),
          runFloorPlanVisionRecognition: () => pendingVision.promise,
        },
      },
    });
    const { FloorPlanOverlayTab } = await import(new URL('../../src/app/components/fengshui/FloorPlanOverlayTab.tsx?r8-floorplan', import.meta.url).href);

    const makeProfile = (id: string, imageId: string) => {
      const profile = createDefaultHouseProfile({ id });
      profile.floorPlan = {
        ...profile.floorPlan,
        imageId,
        imageName: `${id}.png`,
        imageWidth: 800,
        imageHeight: 600,
        topDirection: 'north',
        markers: [{ id: 'mk1', kind: 'door', label: '大门', x: 50, y: 50 }],
      };
      return profile;
    };
    const snapshot = {
      palaces: [],
      residentAnalyses: [],
      rawResidentialResult: { data: { xuankong: { flow: { year: { year: 2026 } } } } },
    } as unknown as WorkbenchSnapshot;

    let profile = makeProfile('house_a', 'img_a');
    let updates = 0;
    const onUpdateProfile = async (update: (prev: typeof profile) => typeof profile) => {
      updates += 1;
      profile = update(profile);
      return true;
    };
    const renderTab = () => render(() => FloorPlanOverlayTab({ profile, snapshot, onUpdateProfile }));

    let tree = renderTab();
    await new Promise(setImmediate);
    tree = renderTab();

    const toolbar = findProps(tree, (props) => typeof props.onRunVision === 'function');
    assert.ok(toolbar);
    assert.equal(toolbar.recognizing, false);

    // Start vision recognition, then switch profile before promise settles
    const visionTask = toolbar.onRunVision();
    tree = renderTab();
    assert.equal(findProps(tree, (props) => typeof props.onRunVision === 'function')?.recognizing, true);

    profile = makeProfile('house_b', 'img_b');
    tree = renderTab();
    await new Promise(setImmediate);
    tree = renderTab();
    assert.equal(findProps(tree, (props) => typeof props.onRunVision === 'function')?.recognizing, false);

    pendingVision.resolve({ patch: { compassCenterX: 12 }, message: 'stale' });
    await visionTask;
    tree = renderTab();
    assert.equal(findProps(tree, (props) => typeof props.onRunVision === 'function')?.recognizing, false);
    assert.equal(profile.floorPlan.compassCenterX, 50);

    // Marker pointercancel must not commit bogus (0, 0) coordinates
    const markerBtn = findProps(tree, (props) => typeof props.onPointerCancel === 'function' && typeof props.onClick === 'function');
    assert.ok(markerBtn);
    const beforeUpdates = updates;
    markerBtn.onPointerDown({
      pointerId: 9,
      clientX: 100,
      clientY: 100,
      preventDefault() {},
      stopPropagation() {},
      currentTarget: { setPointerCapture() {} },
    });
    markerBtn.onPointerCancel({ pointerId: 9, clientX: 0, clientY: 0 });
    assert.equal(updates, beforeUpdates);
    assert.equal(profile.floorPlan.markers[0]?.x, 50);
    dispose();
  });

  test('YarrowTrayVisual enforces two-step preview in fullManual mode, valid slider ARIA, and guarded keyboard events', async (t) => {
    setGlobal(t, 'window', { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
    const { hooks, render } = hookHarness(t);
    const react = {
      ...hooks,
      forwardRef: (fn: unknown) => ({ render: fn }),
      lazy: () => () => null,
      Suspense: () => null,
    };
    mockImports(t, {
      'YarrowTrayVisual.tsx': { react },
      'useHorizontalScrub.ts': { react },
      'ManualCastStudio.tsx': { react },
    });
    const { YarrowTrayVisual } = await import(new URL('../../src/app/components/divination/YarrowTrayVisual.tsx?r8-yarrow', import.meta.url).href);
    const { useInteractiveLiuyaoParts } = await import(new URL('../../src/app/components/divination/ManualCastStudio.tsx?r8-yarrow', import.meta.url).href);

    const selectedCalls: number[] = [];
    const castCalls: number[] = [];
    const renderTray = (fullManual: boolean, selectedSplit: number | null) => render(() => YarrowTrayVisual({
      yarrowYaos: [],
      selectedSplit,
      canTap: true,
      fullManual,
      manualStep: 1,
      manualRemaining: 49,
      onChangeSelectedSplit: (next: number) => selectedCalls.push(next),
      onSplitCast: (split: number) => castCalls.push(split),
    }));

    // fullManual with null selection: slider keeps numeric aria-valuenow + valuetext, reeds are hidden from Tab/a11y
    const nullTree = renderTray(true, null);
    const slider = findProps(nullTree, (props) => props.role === 'slider')!;
    assert.equal(slider['aria-valuenow'], 24);
    assert.equal(slider['aria-valuetext'], '尚未选定分二位置');
    assert.match(slider.className, /max-\[899px\]:gap-\[1\.5px\]/);
    assert.match(slider.className, /max-\[899px\]:px-0\.5/);
    const reeds = collectBy(nullTree, (props) => typeof props.className === 'string' && props.className.includes('yarrow-single-reed'));
    assert.equal(reeds.length, 49);
    assert.ok(reeds.every((reed) => reed.tabIndex === -1 && reed['aria-hidden'] === 'true'));

    // First click in fullManual previews instead of committing immediately
    reeds[9]!.onClick();
    assert.deepEqual(selectedCalls, [10]);
    assert.deepEqual(castCalls, []);

    // Enter/Space on null selection does not cast
    slider.onKeyDown({ key: 'Enter', target: slider, currentTarget: slider, preventDefault() {} });
    assert.deepEqual(castCalls, []);

    // Now selectedSplit = 10: bubbled keydown from child reed is ignored; direct keydown commits 10; clicking ±1 commits 10
    const selectedTree = renderTray(true, 10);
    const selectedSlider = findProps(selectedTree, (props) => props.role === 'slider')!;
    assert.equal(selectedSlider['aria-valuenow'], 10);
    assert.match(selectedSlider['aria-valuetext'], /第 10 策/);

    let bubbledPrevented = false;
    selectedSlider.onKeyDown({
      key: 'Enter',
      target: { child: true },
      currentTarget: selectedSlider,
      preventDefault() { bubbledPrevented = true; },
    });
    assert.equal(bubbledPrevented, false);
    assert.deepEqual(castCalls, []);

    let directPrevented = false;
    selectedSlider.onKeyDown({
      key: ' ',
      target: selectedSlider,
      currentTarget: selectedSlider,
      preventDefault() { directPrevented = true; },
    });
    assert.equal(directPrevented, true);
    assert.deepEqual(castCalls, [10]);

    const selectedReeds = collectBy(selectedTree, (props) => typeof props.className === 'string' && props.className.includes('yarrow-single-reed'));
    selectedReeds[10]!.onClick(); // tappedSplit = 11 (within ±1 of 10) -> commits 10
    assert.deepEqual(castCalls, [10, 10]);
    selectedReeds[20]!.onClick(); // tappedSplit = 21 (far) -> previews 21
    assert.deepEqual(selectedCalls, [10, 21]);
    assert.deepEqual(castCalls, [10, 10]);

    // Empty rows in ManualCastStudio use text-muted-foreground instead of text-subtle-foreground
    const parts = render(() => useInteractiveLiuyaoParts({
      mode: 'yarrow', yarrowLines: [], coinThrows: [], manualYaos: [], isShaking: false,
      onRequestShakeCoin() {}, onUpdateCoins() {}, onUpdateManual() {}, onUpdateYarrow() {},
    }));
    const pendingRows = collectBy(parts.rightContent, (props) => typeof props.className === 'string' && props.className.includes('liuyao-reveal-row'));
    assert.equal(pendingRows.length, 6);
    assert.ok(pendingRows.every((row) => row.className.includes('text-muted-foreground') && !row.className.includes('text-subtle-foreground')));
  });

  test('tokens.css --text-soft meets WCAG AA >= 4.5:1 on both light and dark surfaces and rituals CSS tunes 680-899px', () => {
    const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
    const lightSoft = /:root\s*\{[\s\S]*?--text-soft:\s*(#[0-9a-f]{6})/i.exec(tokens)?.[1];
    const lightMuted = /:root\s*\{[\s\S]*?--text-muted:\s*(#[0-9a-f]{6})/i.exec(tokens)?.[1];
    const darkSoft = /@utility dark-palette-blossom\s*\{[\s\S]*?--text-soft:\s*(#[0-9a-f]{6})/i.exec(tokens)?.[1];
    const darkMuted = /@utility dark-palette-blossom\s*\{[\s\S]*?--text-muted:\s*(#[0-9a-f]{6})/i.exec(tokens)?.[1];
    assert.ok(lightSoft && lightMuted && darkSoft && darkMuted);

    assert.ok(contrastRatio(lightSoft, '#fffdfa') >= 4.5, `light --text-soft ${lightSoft} on #fffdfa`);
    assert.ok(contrastRatio(lightSoft, '#f6f3ec') >= 4.5, `light --text-soft ${lightSoft} on #f6f3ec`);
    assert.ok(contrastRatio(darkSoft, '#1b1a18') >= 4.5, `dark --text-soft ${darkSoft} on #1b1a18`);
    assert.ok(contrastRatio(darkSoft, '#262420') >= 4.5, `dark --text-soft ${darkSoft} on #262420`);
    assert.ok(relativeLuminance(lightSoft) > relativeLuminance(lightMuted), 'light hierarchy preserved');
    assert.ok(relativeLuminance(darkSoft) < relativeLuminance(darkMuted), 'dark hierarchy preserved');

    const ritualsCss = readFileSync(new URL('../../src/styles/divination-rituals.css', import.meta.url), 'utf8');
    assert.match(ritualsCss, /@media\s*\(min-width:\s*680px\)\s*and\s*\(max-width:\s*899px\)/);
    assert.match(ritualsCss, /\.manual-yarrow-tray\s*\{\s*padding-inline:\s*8px;\s*\}/);
    assert.match(ritualsCss, /\.yarrow-single-reed\.is-split-gap\s*\{\s*margin-left:\s*8px;\s*\}/);
  });
});
