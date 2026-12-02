import { ALL_COMPAT_SYSTEMS, COMPAT_SYSTEM_META, type MultiCompatData } from '../v2-ui/multi-compat';
import type { CompatibilityChartTabId } from '../v2-ui/chart-tabs';
import { createBoardHeader } from './dom';
import { el } from './shared';

const togglePositions = new WeakMap<HTMLElement, {
  id: CompatibilityChartTabId;
  pressed: boolean;
  scrollLeft: number;
  restoreFocus: boolean;
}>();

export function renderCompatOverviewBoard(
  container: HTMLElement,
  data: MultiCompatData,
  callbacks: {
    onToggleSystems: (systems: CompatibilityChartTabId[]) => void;
    onOpenSystemTab: (id: CompatibilityChartTabId) => void;
    onRetrySystem: (id: CompatibilityChartTabId) => void;
  },
): boolean {
  const shell = el('section', {
    className: 'wb-shell compat-overview-board-shell',
    ariaLabel: '双人综合合盘总览',
  });

  shell.append(
    createBoardHeader(
      `综合合盘 · ${data.person1Name} × ${data.person2Name}`,
      data.relationshipLabel,
      [{ text: `${data.cards.length}/${ALL_COMPAT_SYSTEMS.length} 体系`, tone: 'accent' }],
    ),
  );

  const toggleBar = el('div', {
    className: 'compat-overview-toggles',
    role: 'group',
    ariaLabel: '选择参合体系',
  });
  let selected = [...data.selectedSystems];
  const previousToggle = togglePositions.get(container);
  togglePositions.delete(container);
  const buttons = new Map<CompatibilityChartTabId, HTMLButtonElement>();
  const syncToggles = () => {
    for (const [id, button] of buttons) {
      const active = selected.includes(id);
      button.className = `workspace-prompt-focus-pill${active ? ' is-active' : ''}`;
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-disabled', String(active && selected.length === 1));
    }
  };
  for (const id of ALL_COMPAT_SYSTEMS) {
    const button = el('button', {
      type: 'button',
      text: COMPAT_SYSTEM_META[id].label,
      onClick: (event) => {
        const active = selected.includes(id);
        if (active && selected.length === 1) return;
        selected = active ? selected.filter((system) => system !== id) : [...selected, id];
        syncToggles();
        togglePositions.set(container, {
          id, pressed: !active, scrollLeft: toggleBar.scrollLeft, restoreFocus: event.detail === 0,
        });
        callbacks.onToggleSystems([...selected]);
      },
    });
    buttons.set(id, button);
    toggleBar.append(button);
  }
  syncToggles();
  const focusTarget = previousToggle && selected.includes(previousToggle.id) === previousToggle.pressed
    ? buttons.get(previousToggle.id) : undefined;
  shell.append(toggleBar);

  const grid = el('div', { className: 'compat-overview-grid' });

  for (const cardData of data.cards) {
    const card = el('div', { className: 'wb-card compat-overview-card' });
    const top = el(
      'div',
      { className: 'compat-overview-card-copy' },
      el('strong', { text: cardData.label }),
      el('div', { className: 'compat-overview-headline', text: cardData.headline }),
    );

    const headlineText = cardData.headline.trim();
    const seenHighlights = new Set<string>([headlineText]);
    for (const line of cardData.highlights) {
      const trimmed = line.trim();
      if (!trimmed || seenHighlights.has(trimmed)) continue;
      seenHighlights.add(trimmed);
      top.append(el('div', { className: 'compat-overview-highlight', text: `· ${line}` }));
      if (seenHighlights.size >= 4) break;
    }
    if (cardData.precisionNote) {
      top.append(el('div', { className: 'compat-overview-highlight', text: cardData.precisionNote }));
    }

    const actionBtn = el('button', {
      type: 'button',
      className: 'workspace-ui-button is-secondary is-small',
      text: '查看完整盘面 →',
      ariaLabel: `查看${cardData.label}完整盘面`,
      onClick: () => callbacks.onOpenSystemTab(cardData.systemId),
    });

    card.append(top, actionBtn);
    grid.append(card);
  }

  for (const { systemId, label, reason } of data.errors) {
    grid.append(el('div', { className: 'wb-card compat-overview-card' },
      el('div', { className: 'compat-overview-card-copy' },
        el('strong', { text: label }),
        el('div', { className: 'compat-overview-headline', text: '计算失败' }),
        reason === '排盘失败' ? undefined : el('div', { className: 'compat-overview-highlight', text: reason }),
      ),
      el('button', {
        type: 'button',
        className: 'workspace-ui-button is-secondary is-small',
        text: '重试',
        ariaLabel: `重试${label}`,
        onClick: () => callbacks.onRetrySystem(systemId),
      }),
    ));
  }

  shell.append(grid);
  container.replaceChildren(shell);
  container.hidden = false;
  if (previousToggle && focusTarget) {
    toggleBar.scrollLeft = previousToggle.scrollLeft;
    if (previousToggle.restoreFocus && container.ownerDocument.activeElement === container.ownerDocument.body) {
      focusTarget.focus();
    }
  }
  return true;
}
