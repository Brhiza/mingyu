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
    onToggleSystem: (id: CompatibilityChartTabId) => void;
    onOpenSystemTab: (id: CompatibilityChartTabId) => void;
  },
): boolean {
  const shell = el('section', {
    className: 'wb-shell compat-overview-board-shell',
    ariaLabel: '双人综合合盘总览',
  });

  shell.append(
    createBoardHeader(
      `综合合盘 · ${data.person1Name} × ${data.person2Name}`,
      `${data.relationshipLabel} · 已参合 ${data.cards.length} 项体系`,
      [{ text: `${data.cards.length}/${ALL_COMPAT_SYSTEMS.length} 体系`, tone: 'accent' }],
    ),
  );

  const toggleBar = el('div', {
    className: 'compat-overview-toggles',
    role: 'group',
    ariaLabel: '选择参合体系',
  });
  const selectedSet = new Set(data.selectedSystems);
  const previousToggle = togglePositions.get(container);
  togglePositions.delete(container);
  let focusTarget: HTMLButtonElement | undefined;
  for (const id of ALL_COMPAT_SYSTEMS) {
    const active = selectedSet.has(id);
    const mustKeep = active && selectedSet.size === 1;
    const button = el('button', {
      type: 'button',
      text: COMPAT_SYSTEM_META[id].label,
      className: `workspace-prompt-focus-pill${active ? ' is-active' : ''}`,
      ariaPressed: String(active),
      onClick: (event) => {
        if (mustKeep) return;
        togglePositions.set(container, {
          id, pressed: !active, scrollLeft: toggleBar.scrollLeft, restoreFocus: event.detail === 0,
        });
        callbacks.onToggleSystem(id);
      },
    });
    if (mustKeep) button.setAttribute('aria-disabled', 'true');
    if (previousToggle?.id === id && previousToggle.pressed === active) focusTarget = button;
    toggleBar.append(button);
  }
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
