const FADE_SELECTOR = '.ws-scroll-fade-y, .ws-scroll-fade-x, .ui-custom-select-sheet-list';
const EDGE_THRESHOLD_PX = 2;

function fadeClassSignature(classAttr: string | null): number {
  if (!classAttr) return 0;
  let mask = 0;
  for (const token of classAttr.split(/\s+/)) {
    if (token === 'ws-scroll-fade-y') mask |= 1;
    else if (token === 'ui-custom-select-sheet-list') mask |= 2;
    else if (token === 'ws-scroll-fade-x') mask |= 4;
  }
  return mask;
}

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
    return;
  }

  htmlEl.classList.remove('is-fade-start', 'is-fade-end');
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
  let timeoutId = 0;
  let flushNeedsAll = false;
  const dirty = new Set<Element>();

  const flushAll = () => {
    rafId = 0;
    timeoutId = 0;
    if (flushNeedsAll) {
      flushNeedsAll = false;
      dirty.clear();
      doc.querySelectorAll(FADE_SELECTOR).forEach(syncElementScrollFade);
      return;
    }
    dirty.forEach(syncElementScrollFade);
    dirty.clear();
  };

  const scheduleSync = (target?: Element | null) => {
    if (target) {
      if (!flushNeedsAll) dirty.add(target);
    } else {
      flushNeedsAll = true;
      dirty.clear();
    }
    if (rafId || timeoutId) return;
    if (typeof win.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(flushAll);
    } else if (typeof win.setTimeout === 'function') {
      timeoutId = win.setTimeout(flushAll, 16);
    }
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
  const observer = Observer && doc.body ? new Observer((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target;
        if (!(target instanceof Element)) continue;
        if (fadeClassSignature(record.oldValue) !== fadeClassSignature(target.getAttribute('class'))) {
          scheduleSync(target);
        }
        continue;
      }
      if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(FADE_SELECTOR)) scheduleSync(node);
          if (typeof node.querySelectorAll === 'function') {
            node.querySelectorAll(FADE_SELECTOR).forEach((el) => scheduleSync(el));
          }
        }
        const target = record.target;
        if (target instanceof Element) {
          const container = target.matches(FADE_SELECTOR)
            ? target
            : target.closest?.(FADE_SELECTOR);
          if (container) scheduleSync(container);
        }
      }
    }
  }) : null;
  if (observer && doc.body) {
    observer.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
      attributeOldValue: true,
    });
  }

  doc.querySelectorAll(FADE_SELECTOR).forEach(syncElementScrollFade);

  return () => {
    if (rafId) {
      win.cancelAnimationFrame?.(rafId);
      rafId = 0;
    }
    if (timeoutId) {
      win.clearTimeout?.(timeoutId);
      timeoutId = 0;
    }
    doc.removeEventListener('scroll', onScroll, true);
    win.removeEventListener('resize', onResize);
    observer?.disconnect();
  };
}
