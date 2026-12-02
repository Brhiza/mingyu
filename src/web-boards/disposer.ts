import { warnDev } from '../lib/dev-log';

export type BoardFrameScheduler = (node: HTMLElement, draw: () => void) => void;

export function createBoardDisposer() {
  const controller = new AbortController();
  const cleanups = new Set<() => void>();
  const pendingFrames = new Map<HTMLElement, () => void>();
  const frameIds = new Map<HTMLElement, number>();
  let mounted = false;

  function scheduleFrame(node: HTMLElement, draw: () => void) {
    const previous = frameIds.get(node);
    if (previous !== undefined) globalThis.cancelAnimationFrame?.(previous);
    if (typeof requestAnimationFrame !== 'function') return;
    const id = requestAnimationFrame(() => {
      frameIds.delete(node);
      if (!controller.signal.aborted && node.isConnected !== false) draw();
    });
    frameIds.set(node, id);
  }
  const runCleanup = (cleanup: () => void) => {
    try {
      cleanup();
    } catch (error) {
      warnDev('web-boards', '清理盘面资源失败', error);
    }
  };

  return {
    signal: controller.signal,
    add(cleanup: () => void) {
      if (controller.signal.aborted) runCleanup(cleanup);
      else cleanups.add(cleanup);
    },
    requestFrame(node: HTMLElement, draw: () => void) {
      if (controller.signal.aborted) return;
      if (mounted) scheduleFrame(node, draw);
      else pendingFrames.set(node, draw);
    },
    didMount() {
      if (controller.signal.aborted) return;
      mounted = true;
      for (const [node, draw] of pendingFrames) scheduleFrame(node, draw);
      pendingFrames.clear();
    },
    dispose() {
      if (controller.signal.aborted) return;
      controller.abort();
      pendingFrames.clear();
      for (const id of frameIds.values()) globalThis.cancelAnimationFrame?.(id);
      frameIds.clear();
      const pending = [...cleanups].reverse();
      cleanups.clear();
      for (const cleanup of pending) runCleanup(cleanup);
    },
  };
}
