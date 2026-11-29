import { ALL_COMPAT_SYSTEMS, COMPAT_SYSTEM_META, type MultiCompatData } from '../v2-ui/multi-compat';
import type { CompatibilityChartTabId } from '../v2-ui/chart-tabs';
import { createBoardHeader } from './dom';
import { el } from './shared';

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

  const toggleBar = el('div');
  toggleBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px;';
  const selectedSet = new Set(data.selectedSystems);
  for (const id of ALL_COMPAT_SYSTEMS) {
    const active = selectedSet.has(id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = COMPAT_SYSTEM_META[id].label;
    btn.className = `workspace-prompt-focus-pill${active ? ' is-active' : ''}`;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.addEventListener('click', () => callbacks.onToggleSystem(id));
    toggleBar.append(btn);
  }
  shell.append(toggleBar);

  const grid = el('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:10px;';

  for (const cardData of data.cards) {
    const card = el('div', { className: 'wb-card' });
    card.style.cssText = 'padding:12px;display:flex;flex-direction:column;justify-content:space-between;gap:8px;border:1px solid var(--border-subtle,rgba(128,128,128,.2));border-radius:10px;';

    const top = el('div');
    top.style.cssText = 'display:flex;flex-direction:column;gap:5px;';

    const titleRow = el('div');
    titleRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;';
    const titleEl = el('strong', { text: cardData.label });
    titleEl.style.cssText = 'font-size:13px;';
    titleRow.append(titleEl);

    const headline = el('div', { text: cardData.headline });
    headline.style.cssText = 'font-size:12.5px;font-weight:600;color:var(--accent-strong,#9a6700);';

    top.append(titleRow, headline);

    for (const line of cardData.highlights.slice(0, 3)) {
      const p = el('div', { text: `· ${line}` });
      p.style.cssText = 'font-size:12px;opacity:0.85;line-height:1.45;';
      top.append(p);
    }

    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'workspace-ui-button is-secondary is-small';
    actionBtn.textContent = '查看完整盘面 →';
    actionBtn.addEventListener('click', () => callbacks.onOpenSystemTab(cardData.systemId));

    card.append(top, actionBtn);
    grid.append(card);
  }

  shell.append(grid);
  container.replaceChildren(shell);
  container.hidden = false;
  return true;
}
