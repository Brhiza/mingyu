import * as React from 'react';
import { useIsMobileViewport } from './useMediaQuery';

export interface MobileKeyboardMetricsInput {
  layoutHeight: number;
  visualHeight: number;
  visualOffsetTop: number;
  baselineHeight: number;
  isInputFocused: boolean;
}

export interface MobileKeyboardMetrics {
  /** Exact Y coordinate of the visual viewport bottom edge relative to position:fixed top:0 */
  visualBottomY: number;
  /** Layout viewport bottom vs visual viewport bottom (px) */
  visualBottomInset: number;
  /** True when the keyboard is open via visual shrink, layout shrink (resizes-content), or focused input */
  keyboardOpen: boolean;
  /** Current usable visible height (px) */
  visibleHeight: number;
}

export function computeMobileKeyboardMetrics(
  input: MobileKeyboardMetricsInput,
): MobileKeyboardMetrics {
  const visualBottomY = Math.max(200, Math.round(input.visualOffsetTop + input.visualHeight));
  const rawBottomInset = Math.max(
    0,
    Math.round(input.layoutHeight - (input.visualOffsetTop + input.visualHeight)),
  );
  // Ignore tiny browser toolbar / fractional zoom jitter (<= 40px)
  const visualBottomInset = rawBottomInset > 40 ? rawBottomInset : 0;
  const heightDelta = Math.max(0, Math.round(input.baselineHeight - input.visualHeight));
  const keyboardOpen =
    visualBottomInset > 60 || heightDelta > 100 || Boolean(input.isInputFocused);

  return {
    visualBottomY,
    visualBottomInset,
    keyboardOpen,
    visibleHeight: Math.max(200, Math.round(input.visualHeight)),
  };
}

function readViewportMetrics(
  baselineHeightRef: React.MutableRefObject<number>,
  lastWidthRef: React.MutableRefObject<number>,
  isInputFocused: boolean,
): MobileKeyboardMetrics {
  if (typeof window === 'undefined') {
    return { visualBottomY: 800, visualBottomInset: 0, keyboardOpen: false, visibleHeight: 800 };
  }
  const vv = window.visualViewport;
  const width = Math.round(vv?.width ?? window.innerWidth);
  const layoutHeight = window.innerHeight;
  const visualHeight = vv?.height ?? window.innerHeight;
  const visualOffsetTop = vv?.offsetTop ?? 0;

  if (Math.abs(width - lastWidthRef.current) > 20) {
    lastWidthRef.current = width;
    baselineHeightRef.current = Math.max(layoutHeight, visualHeight);
  } else if (!isInputFocused) {
    baselineHeightRef.current = Math.max(baselineHeightRef.current, layoutHeight, visualHeight);
  }

  return computeMobileKeyboardMetrics({
    layoutHeight,
    visualHeight,
    visualOffsetTop,
    baselineHeight: baselineHeightRef.current || layoutHeight,
    isInputFocused,
  });
}

function sameMobileKeyboardMetrics(a: MobileKeyboardMetrics, b: MobileKeyboardMetrics): boolean {
  return a.visualBottomY === b.visualBottomY
    && a.visualBottomInset === b.visualBottomInset
    && a.keyboardOpen === b.keyboardOpen
    && a.visibleHeight === b.visibleHeight;
}

let globalKeyboardSyncCount = 0;

function isEditableInputElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  if (target.tagName !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type?.toLowerCase();
  return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(type);
}

/**
 * 根壳层零重渲染全局软键盘同步器：维护 html.is-mobile-keyboard-open 与 --mobile-visual-height。
 */
export function GlobalMobileKeyboardSync(): null {
  const isMobileViewport = useIsMobileViewport();
  const baselineHeightRef = React.useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 800,
  );
  const lastWidthRef = React.useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 390,
  );
  const focusedRef = React.useRef<boolean>(false);

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    globalKeyboardSyncCount += 1;
    let rafId = 0;
    const timers: number[] = [];
    const clearTimers = () => {
      while (timers.length) window.clearTimeout(timers.pop()!);
    };
    const root = document.documentElement;
    const apply = () => {
      const next = readViewportMetrics(baselineHeightRef, lastWidthRef, focusedRef.current);
      const active = isMobileViewport && next.keyboardOpen;
      root.classList.toggle('is-mobile-keyboard-open', active);
      if (active) root.style.setProperty('--mobile-visual-height', `${next.visibleHeight}px`);
      else root.style.removeProperty('--mobile-visual-height');
    };
    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        apply();
      });
    };
    const onFocusIn = (event: FocusEvent) => {
      focusedRef.current = isEditableInputElement(event.target);
      schedule();
      if (focusedRef.current) {
        clearTimers();
        for (const delay of [60, 180, 360]) timers.push(window.setTimeout(apply, delay));
      }
    };
    const onFocusOut = () => {
      clearTimers();
      timers.push(window.setTimeout(() => {
        focusedRef.current = isEditableInputElement(document.activeElement);
        apply();
      }, 32));
    };

    focusedRef.current = isEditableInputElement(document.activeElement);
    apply();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', schedule);
    vv?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      globalKeyboardSyncCount = Math.max(0, globalKeyboardSyncCount - 1);
      if (rafId) window.cancelAnimationFrame(rafId);
      clearTimers();
      vv?.removeEventListener('resize', schedule);
      vv?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      if (globalKeyboardSyncCount === 0) {
        root.classList.remove('is-mobile-keyboard-open');
        root.style.removeProperty('--mobile-visual-height');
      }
    };
  }, [isMobileViewport]);

  return null;
}

/**
 * 监听移动端软键盘弹出高度变化（兼容 iOS Safari visualViewport 缩窄与 Android resizes-content 视口压缩），
 * 提供基于视觉视口底沿的精确定位坐标 visualBottomY，并在无全局同步器时兜底同步 html.is-mobile-keyboard-open。
 */
export function useMobileViewportKeyboard(isInputFocused: boolean): {
  isMobileViewport: boolean;
  visualBottomY: number;
  visualBottomInset: number;
  keyboardOpen: boolean;
  visibleHeight: number;
} {
  const isMobileViewport = useIsMobileViewport();

  const baselineHeightRef = React.useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 800,
  );
  const lastWidthRef = React.useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 390,
  );

  const [metrics, setMetrics] = React.useState<MobileKeyboardMetrics>(() =>
    readViewportMetrics(baselineHeightRef, lastWidthRef, isInputFocused),
  );

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;

    const syncNow = () => {
      const next = readViewportMetrics(baselineHeightRef, lastWidthRef, isInputFocused);
      setMetrics((prev) => (sameMobileKeyboardMetrics(prev, next) ? prev : next));
    };

    const scheduleSync = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        syncNow();
      });
    };

    syncNow();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', scheduleSync);
    vv?.addEventListener('scroll', scheduleSync);
    window.addEventListener('resize', scheduleSync);
    window.addEventListener('scroll', scheduleSync, { passive: true });

    // 捕获 iOS / 微信内置浏览器延迟弹出键盘动画后的高度终态
    const timers: number[] = [];
    if (isInputFocused) {
      for (const delay of [60, 180, 360]) {
        timers.push(window.setTimeout(syncNow, delay));
      }
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      for (const id of timers) window.clearTimeout(id);
      vv?.removeEventListener('resize', scheduleSync);
      vv?.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync);
    };
  }, [isInputFocused]);

  React.useEffect(() => {
    if (typeof document === 'undefined' || globalKeyboardSyncCount > 0) return;
    const root = document.documentElement;
    const active = isMobileViewport && metrics.keyboardOpen;
    root.classList.toggle('is-mobile-keyboard-open', active);
    if (active) {
      root.style.setProperty('--mobile-visual-height', `${metrics.visibleHeight}px`);
    } else {
      root.style.removeProperty('--mobile-visual-height');
    }
  }, [isMobileViewport, metrics.keyboardOpen, metrics.visibleHeight]);

  React.useEffect(() => () => {
    if (typeof document === 'undefined' || globalKeyboardSyncCount > 0) return;
    const root = document.documentElement;
    root.classList.remove('is-mobile-keyboard-open');
    root.style.removeProperty('--mobile-visual-height');
  }, []);

  return {
    isMobileViewport,
    visualBottomY: metrics.visualBottomY,
    visualBottomInset: metrics.visualBottomInset,
    keyboardOpen: metrics.keyboardOpen,
    visibleHeight: metrics.visibleHeight,
  };
}
