const FADE_SELECTOR = '.ws-scroll-fade-y, .ws-scroll-fade-x, .ui-custom-select-sheet-list';
const EDGE_THRESHOLD_PX = 2;

export function syncElementScrollFade(el: Element): void {
  const htmlEl = el as HTMLElement;
  const hasY = htmlEl.classList.contains('ws-scroll-fade-y') || htmlEl.classList.contains('ui-custom-select-sheet-list');
  const hasX = htmlEl.classList.contains('ws-scroll-fade-x');

  if (hasY) {
    const maxScroll = Math.max(0, htmlEl.scrollHeight - htmlEl.clientHeight);
    if (maxScroll <= EDGE_THRESHOLD_PX) {
      htmlEl.classList.remove('is-fade-start', 'is-fade-end');
    } else {
      htmlEl.classList.toggle('is-fade-start', htmlEl.scrollTop > EDGE_THRESHOLD_PX);
      htmlEl.classList.toggle('is-fade-end', htmlEl.scrollTop < maxScroll - EDGE_THRESHOLD_PX);
    }
    return;
  }

  if (hasX) {
    const maxScroll = Math.max(0, htmlEl.scrollWidth - htmlEl.clientWidth);
    if (maxScroll <= EDGE_THRESHOLD_PX) {
      htmlEl.classList.remove('is-fade-start', 'is-fade-end');
    } else {
      const left = Math.abs(htmlEl.scrollLeft);
      htmlEl.classList.toggle('is-fade-start', left > EDGE_THRESHOLD_PX);
      htmlEl.classList.toggle('is-fade-end', left < maxScroll - EDGE_THRESHOLD_PX);
    }
  }
}

type WindowWithFadeGlobals = Window & {
  CSS?: typeof CSS;
  MutationObserver?: typeof MutationObserver;
};

export function initScrollFadeFallback(
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): () => void {
  if (
    !win ||
    !doc ||
    typeof win.addEventListener !== 'function' ||
    typeof doc.addEventListener !== 'function' ||
    typeof doc.querySelectorAll !== 'function'
  ) {
    return () => {};
  }
  const winGlobals: WindowWithFadeGlobals = win;
  const cssObj = winGlobals.CSS ?? (typeof CSS !== 'undefined' ? CSS : undefined);
  if (cssObj?.supports?.('animation-timeline', 'scroll()')) {
    return () => {};
  }

  let rafId = 0;
  const dirty = new Set<Element>();

  const flushAll = () => {
    rafId = 0;
    if (dirty.size === 0) {
      doc.querySelectorAll(FADE_SELECTOR).forEach(syncElementScrollFade);
      return;
    }
    dirty.forEach(syncElementScrollFade);
    dirty.clear();
  };

  const scheduleSync = (target?: Element | null) => {
    if (target) dirty.add(target);
    else dirty.clear();
    if (rafId) return;
    const raf = win.requestAnimationFrame ?? ((cb: FrameRequestCallback) => win.setTimeout(cb, 16));
    rafId = raf(flushAll);
  };

  const onScroll = (event: Event) => {
    const target = event.target;
    if (target instanceof Element && target.matches(FADE_SELECTOR)) {
      scheduleSync(target);
    }
  };

  const onResize = () => scheduleSync();

  doc.addEventListener('scroll', onScroll, true);
  win.addEventListener('resize', onResize, { passive: true });

  const Observer = winGlobals.MutationObserver ??
    (typeof MutationObserver !== 'undefined' ? MutationObserver : undefined);
  const observer = Observer && doc.body ? new Observer(() => scheduleSync()) : null;
  if (observer && doc.body) {
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }

  doc.querySelectorAll(FADE_SELECTOR).forEach(syncElementScrollFade);

  return () => {
    if (rafId && win.cancelAnimationFrame) win.cancelAnimationFrame(rafId);
    doc.removeEventListener('scroll', onScroll, true);
    win.removeEventListener('resize', onResize);
    observer?.disconnect();
  };
}
