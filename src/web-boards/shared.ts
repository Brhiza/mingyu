import {
  closeTermModalSession,
  openTermModalSession,
  type TermModalFallback,
} from '../app/modal-bus';
import {
  BEIJING_TIMEZONE_HOURS,
  formatCivilDateTime,
  getUtcDateTimeParts,
  shiftUtcTimestampByTimezone,
  type CivilDateTimeParts,
} from '../systems/shared/fixed-offset-time';
import { activateBoardModal, asNumber, asRecord, createBoardSvgIcon, el } from './dom';
export { el, svgEl, type DomChild } from './dom';

export function formatCandidateClock(
  timestamp: unknown,
  timezone: unknown,
  localStart?: unknown,
  includeDate = false,
): string {
  const local = asRecord(localStart);
  let clock: string | undefined;
  if (local && ['year', 'month', 'day', 'hour', 'minute', 'second'].every((key) => Number.isInteger(local[key]))) {
    const formatted = formatCivilDateTime(local as unknown as CivilDateTimeParts);
    const date = new Date(`${formatted}Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString() === `${formatted}.000Z`) clock = formatted;
  }

  if (!clock) {
    const instant = asNumber(timestamp);
    if (instant === undefined || !Number.isFinite(new Date(instant).getTime())) return '—';
    const offset = asNumber(timezone) ?? BEIJING_TIMEZONE_HOURS;
    const shifted = new Date(shiftUtcTimestampByTimezone(instant, offset));
    if (!Number.isFinite(shifted.getTime())) return '—';
    clock = formatCivilDateTime(getUtcDateTimeParts(shifted));
  }
  return includeDate ? clock.replace('T', ' ') : clock.slice(-8, -3);
}

export type Wuxing = '木' | '火' | '土' | '金' | '水';

const WUXING_MAP: Record<string, Wuxing> = {
  甲: '木',
  乙: '木',
  寅: '木',
  卯: '木',
  木: '木',
  丙: '火',
  丁: '火',
  巳: '火',
  午: '火',
  火: '火',
  戊: '土',
  己: '土',
  辰: '土',
  戌: '土',
  丑: '土',
  未: '土',
  土: '土',
  庚: '金',
  辛: '金',
  申: '金',
  酉: '金',
  金: '金',
  壬: '水',
  癸: '水',
  亥: '水',
  子: '水',
  水: '水',
};

export function getWuxing(value: string | undefined): Wuxing | undefined {
  if (!value) return undefined;
  return WUXING_MAP[value.trim()];
}

export function renderOptionalBoardSection(render: () => HTMLElement | undefined): HTMLElement | undefined {
  try {
    return render();
  } catch {
    // Saved results may predate the data required by an optional section.
    return undefined;
  }
}

export function unwrapBoardData(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  if ('data' in record && record.data && typeof record.data === 'object') {
    return record.data as Record<string, unknown>;
  }
  return record;
}

export interface TermPanelController {
  element: HTMLElement;
  open: (query: string) => void;
  close: () => void;
}

export function openTermModal(query: string, fallback?: TermModalFallback): void {
  openTermModalSession(query, fallback);
}

/** 创建带统一点击弹窗行为的术数术语按钮。 */
export function createTermTrigger(
  label: string,
  query: string,
  extraClass?: string,
  fallback?: TermModalFallback,
): HTMLButtonElement {
  return el('button', {
    type: 'button',
    className: extraClass ? `board-term-trigger ${extraClass}` : 'board-term-trigger',
    text: label,
    title: `点击查看「${label}」详情与经文/百科释义`,
    onClick: (event) => {
      event.stopPropagation();
      openTermModal(query, fallback);
    },
  });
}

export function createTermPanel(defaultCategory?: string): TermPanelController {
  const element = el('aside', {
    className: 'board-term-panel',
    ariaLabel: '术语解释',
  });
  element.hidden = true;

  return {
    element,
    open(query: string) {
      const cleaned = query.trim();
      if (!cleaned) return;
      openTermModal(cleaned, defaultCategory ? { category: defaultCategory } : undefined);
    },
    close() {
      element.hidden = true;
      element.replaceChildren();
      closeTermModalSession();
    },
  };
}

/** 创建轻量级术语胶囊导航栏，点击直达对应分类的术语百科弹窗。 */
export function createTermChipsBar(
  items: ReadonlyArray<string | { label: string; query: string }>,
  category: string,
  extraClass = 'wb-chip-wrap',
): HTMLElement {
  const wrap = el('div', { className: extraClass });
  const seen = new Set<string>();
  for (const item of items) {
    const label = typeof item === 'string' ? item : item.label;
    const query = typeof item === 'string' ? item : item.query;
    const cleaned = label.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    wrap.append(createTermTrigger(cleaned, query, 'wb-badge wb-badge-neutral', { category }));
  }
  return wrap;
}

export interface MobileDetailSheetController {
  element: HTMLElement;
  open: () => void;
  close: () => void;
}

// 与 boards-common.css 中抽屉布局生效的查询一致。
const DETAIL_SHEET_MEDIA_QUERY = '(max-width: 899px)';

/**
 * 移动端 (< 900px) 宫位详情底部抽屉包装器：桌面端保持原地静态展示，移动端点击宫位后以 Bottom Sheet 滑出。
 */
export function createMobileDetailSheet(
  detailCard: HTMLElement,
  options?: { label?: string; closeLabel?: string },
): MobileDetailSheetController {
  const sheet = el('div', { className: 'wb-detail-sheet' });
  const backdrop = el('div', {
    className: 'wb-detail-backdrop',
    onClick: () => close(),
  });
  backdrop.setAttribute('aria-hidden', 'true');

  const closeBtn = el('button', {
    type: 'button',
    className: 'wb-detail-close',
    ariaLabel: options?.closeLabel ?? '关闭宫位详情',
    onClick: () => close(),
  });
  closeBtn.append(createBoardSvgIcon('M18 6 6 18M6 6l12 12', 16));

  const bar = el(
    'div',
    { className: 'wb-detail-sheet-bar' },
    el('span', { className: 'wb-detail-sheet-spacer' }),
    el('span', { className: 'wb-detail-handle' }),
    closeBtn,
  );

  const panel = el(
    'div',
    {
      className: 'wb-detail-sheet-panel',
      ariaLabel: options?.label ?? '宫位详情',
    },
    bar,
    detailCard,
  );

  sheet.append(backdrop, panel);

  let deactivate: (() => void) | undefined;
  const close = () => deactivate?.();

  const open = () => {
    if (deactivate || !sheet.isConnected) return;
    const media = window.matchMedia(DETAIL_SHEET_MEDIA_QUERY);
    if (!media.matches) return;
    sheet.classList.add('is-open');
    panel.setAttribute('role', 'dialog');
    panel.scrollTop = 0;
    deactivate = activateBoardModal(sheet, sheet, panel, closeBtn, () => {
      sheet.classList.remove('is-open');
      panel.removeAttribute('role');
      deactivate = undefined;
    }, media);
  };

  return { element: sheet, open, close };
}
