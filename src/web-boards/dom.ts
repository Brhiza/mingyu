export { asArray, asNumber, asRecord, asString, type UnknownRecord } from '../lib/record-coerce';

export type DomChild = Node | string | number | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrsOrClass?: string | {
    className?: string;
    text?: string;
    title?: string;
    role?: string;
    type?: 'button' | 'submit' | 'reset';
    dataset?: Record<string, string | undefined>;
    ariaLabel?: string;
    ariaPressed?: string;
    onClick?: (event: MouseEvent) => void;
  },
  ...children: DomChild[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (typeof attrsOrClass === 'string' || attrsOrClass === undefined) {
    if (attrsOrClass) node.className = attrsOrClass;
    if (children.length === 1 && typeof children[0] === 'string') {
      node.textContent = children[0];
      return node;
    }
  }
  const attrs = typeof attrsOrClass === 'string' ? undefined : attrsOrClass;
  if (attrs) {
    if (attrs.className) node.className = attrs.className;
    if (attrs.text !== undefined) node.textContent = attrs.text;
    if (attrs.title) node.title = attrs.title;
    if (attrs.role) node.setAttribute('role', attrs.role);
    if (attrs.type && tag === 'button') (node as HTMLButtonElement).type = attrs.type;
    if (attrs.ariaLabel) node.setAttribute('aria-label', attrs.ariaLabel);
    if (attrs.ariaPressed) node.setAttribute('aria-pressed', attrs.ariaPressed);
    if (attrs.dataset && node.dataset) {
      for (const [key, val] of Object.entries(attrs.dataset)) {
        if (val !== undefined) node.dataset[key] = val;
      }
    }
    if (attrs.onClick) {
      const handler = attrs.onClick;
      node.addEventListener('click', (event) => handler(event as MouseEvent));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'number' ? String(child) : child);
  }
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number | undefined>,
  ...children: (SVGElement | string | null | undefined | false)[]
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val !== undefined) node.setAttribute(key, String(val));
    }
  }
  for (const child of children) {
    if (!child) continue;
    if (typeof child === 'string') {
      node.append(document.createTextNode(child));
    } else {
      node.append(child);
    }
  }
  return node;
}

export function createBoardSvgIcon(
  pathD: string,
  size = 14,
  strokeWidth = 2,
): SVGSVGElement {
  const svg = svgEl('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': strokeWidth,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  svg.append(svgEl('path', { d: pathD }));
  return svg;
}

export function createBoardHeader(
  title: string,
  subtitle?: string,
  badges?: Array<{ text: string; tone?: 'accent' | 'neutral' | 'good' | 'warn' }>,
): HTMLElement {
  const header = el('div', 'wb-header');
  const titleWrap = el('div', 'wb-header-main');
  titleWrap.append(el('h3', 'wb-title', title));
  if (subtitle) {
    titleWrap.append(el('p', 'wb-subtitle', subtitle));
  }
  header.append(titleWrap);

  if (badges && badges.length > 0) {
    const badgeRow = el('div', 'wb-badges');
    for (const badge of badges) {
      if (!badge.text) continue;
      const tone = badge.tone ?? 'neutral';
      badgeRow.append(el('span', `wb-badge wb-badge-${tone}`, badge.text));
    }
    if (badgeRow.childElementCount > 0) header.append(badgeRow);
  }
  return header;
}

export function createMetaGrid(items: Array<[string, string | undefined]>): HTMLElement | undefined {
  const valid = items.filter((item): item is [string, string] => Boolean(item[1]));
  if (valid.length === 0) return undefined;
  const entries = valid.map(([label, value]) => ({
    label,
    value,
    isWide: value.length > 28 || value.includes('\n'),
  }));
  const wideCount = entries.filter((e) => e.isWide).length;
  const compactCount = entries.length - wideCount;
  const compactRuns: number[] = [];
  let run = 0;
  for (const entry of entries) {
    if (entry.isWide) {
      if (run > 0) compactRuns.push(run);
      run = 0;
    } else {
      run += 1;
    }
  }
  if (run > 0) compactRuns.push(run);
  const multiCompactRuns = compactRuns.filter((n) => n > 1);

  let gridClass = 'wb-meta-grid';
  if (entries.length === 1) {
    gridClass = 'wb-meta-grid is-single';
  } else if (wideCount === 0 && entries.length === 4) {
    gridClass = 'wb-meta-grid is-quad';
  } else if (
    (wideCount === 0 && entries.length === 2) ||
    (wideCount > 0 && multiCompactRuns.length > 0 && multiCompactRuns.every((n) => n === 2 || n === 4))
  ) {
    gridClass = 'wb-meta-grid is-pair';
  }
  const dl = el('dl', gridClass);
  for (const entry of entries) {
    const item = el('div', entry.isWide ? 'wb-meta-item is-wide' : 'wb-meta-item');
    item.append(el('dt', 'wb-meta-label', entry.label));
    item.append(el('dd', 'wb-meta-value', entry.value));
    dl.append(item);
  }
  return dl;
}

let activeBoardModal: { owner: HTMLElement; close: () => void } | undefined;
const boardModalListeners = new Set<() => void>();

export function getBoardModalDismiss(): (() => void) | undefined {
  return activeBoardModal?.close;
}

export function subscribeBoardModal(listener: () => void): () => void {
  boardModalListeners.add(listener);
  return () => { boardModalListeners.delete(listener); };
}

function notifyBoardModalChanged() {
  for (const listener of boardModalListeners) listener();
}

export function destroyBoardModal(container: HTMLElement): void {
  if (activeBoardModal && container.contains(activeBoardModal.owner)) activeBoardModal.close();
}

export function activateBoardModal(
  owner: HTMLElement,
  overlay: HTMLElement,
  dialog: HTMLElement,
  initialFocus: HTMLElement,
  onClose: () => void,
  media?: MediaQueryList,
): () => void {
  activeBoardModal?.close();
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const inertElements: HTMLElement[] = [];
  for (let current: HTMLElement | null = overlay; current?.parentElement && current !== document.body; current = current.parentElement) {
    for (const sibling of current.parentElement.children) {
      if (sibling !== current && sibling instanceof HTMLElement && !sibling.inert) {
        sibling.inert = true;
        inertElements.push(sibling);
      }
    }
  }
  dialog.setAttribute('aria-modal', 'true');
  const close = () => {
    if (activeBoardModal?.close !== close) return;
    activeBoardModal = undefined;
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('mingyu:edge-swipe-back', onEdgeSwipe);
    media?.removeEventListener('change', onMediaChange);
    dialog.removeAttribute('aria-modal');
    for (const item of inertElements) item.inert = false;
    notifyBoardModalChanged();
    onClose();
    if (previousFocus?.isConnected && previousFocus !== document.body) previousFocus.focus();
    else if (owner.isConnected) owner.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      const focusable = [...dialog.querySelectorAll<HTMLElement>(
        'button, a[href], input, select, textarea, summary, [tabindex]',
      )].filter((node) => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
      const index = focusable.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? focusable.at(-1) : focusable[0];
      if (index < 0 || index === (event.shiftKey ? 0 : focusable.length - 1)) {
        event.preventDefault();
        (next ?? initialFocus).focus();
      }
    }
  };
  const onEdgeSwipe = (event: Event) => {
    event.preventDefault();
    close();
  };
  const onMediaChange = (event: MediaQueryListEvent) => {
    if (!event.matches) close();
  };
  activeBoardModal = { owner, close };
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('mingyu:edge-swipe-back', onEdgeSwipe);
  media?.addEventListener('change', onMediaChange);
  initialFocus.focus();
  notifyBoardModalChanged();
  return close;
}

export function openBoardInfoModal(
  title: string,
  buildContent: () => HTMLElement | DocumentFragment,
  owner?: HTMLElement,
): void {
  if (typeof document === 'undefined') return;
  activeBoardModal?.close();

  const overlay = el('div', 'wb-info-modal-overlay');
  const dialog = el('div', 'wb-info-modal-dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', title);

  const head = el('div', 'wb-info-modal-head');
  head.append(el('h4', 'wb-info-modal-title', title));
  const closeBtn = el('button', 'wb-info-modal-close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭弹窗');
  closeBtn.append(createBoardSvgIcon('M18 6 6 18M6 6l12 12', 14));
  head.append(closeBtn);

  const body = el('div', 'wb-info-modal-body');
  body.append(buildContent());

  dialog.append(head, body);
  overlay.append(dialog);

  document.body.append(overlay);
  const close = activateBoardModal(
    owner ?? (document.activeElement instanceof HTMLElement ? document.activeElement : overlay),
    overlay, dialog, closeBtn, () => overlay.remove(),
  );

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  closeBtn.addEventListener('click', close);
}

export function createBoardModalTrigger(
  label: string,
  title: string,
  buildContent: () => HTMLElement | DocumentFragment,
  badge?: string,
): HTMLButtonElement {
  const btn = el('button', 'wb-detail-trigger-btn');
  btn.type = 'button';
  btn.append(el('span', 'wb-detail-trigger-label', label));
  if (badge) {
    btn.append(el('span', 'wb-detail-trigger-badge', badge));
  }
  const arrow = el('span', 'wb-detail-trigger-arrow');
  arrow.append(createBoardSvgIcon('m9 18 6-6-6-6', 14));
  btn.append(arrow);
  btn.addEventListener('click', () => openBoardInfoModal(title, buildContent, btn));
  return btn;
}

export function createBoardDetailBar(
  triggers: Array<HTMLElement | undefined | null>,
): HTMLElement | undefined {
  const valid = triggers.filter((node): node is HTMLElement => Boolean(node));
  if (valid.length === 0) return undefined;
  const bar = el('div', 'wb-detail-actions-bar');
  bar.append(...valid);
  return bar;
}

export function appendBoardTriggerButton(host: HTMLElement, btn: HTMLElement | undefined | null) {
  if (!btn) return;
  const bars = host.querySelectorAll<HTMLElement>('.wb-detail-actions-bar');
  const lastBar = bars.length > 0 ? bars[bars.length - 1] : undefined;
  if (lastBar) {
    lastBar.append(btn);
    return;
  }
  const bar = createBoardDetailBar([btn]);
  if (!bar) return;
  const singleChild =
    host.childElementCount === 1 && host.firstElementChild instanceof HTMLElement
      ? host.firstElementChild
      : undefined;
  if (singleChild && !singleChild.classList.contains('wb-classics-card')) {
    singleChild.append(bar);
  } else {
    host.append(bar);
  }
}

export function createBoardSection(title: string, ...children: DomChild[]): HTMLDivElement {
  return el('div', 'lr-section', el('h4', 'lr-section-title', title), ...children);
}

interface MiniCard {
  title: string;
  tone?: 'good' | 'warn';
  badge?: DomChild;
  range?: string;
  note?: string;
  compact?: boolean;
}

export function createMiniCardGrid<T>(
  items: readonly T[],
  describe: (item: T) => MiniCard,
): HTMLDivElement {
  return el('div', 'al-hours-grid', ...items.map((item) => {
    const { title, tone, badge, range, note, compact } = describe(item);
    const name = el('strong', 'al-hour-name', title);
    return el(
      'div',
      `al-hour-card${tone ? ` is-${tone}` : ''}`,
      compact ? name : el('div', 'al-hour-top', name, badge),
      range !== undefined && el('div', 'al-hour-range', range),
      note !== undefined && el('div', 'al-hour-yi', note),
    );
  }));
}
