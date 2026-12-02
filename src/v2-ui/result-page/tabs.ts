import { methodLabels, type Method } from '../../method-meta';
import { toast } from '../../components/ui/toast';
import { formatCaseSummary, getPersonalCaseById } from '../cases-store';
import { COMPATIBILITY_CHART_TABS, PERSONAL_CHART_TABS } from '../chart-payloads';
import { type ResultPageOptions, type ResultState, type ResultPageContext } from './state';
import { preloadResultWorkspace, type ResultLayout } from './layout';
import type { ResultPrompt } from './prompt';

export function createResultTabs(
  options: ResultPageOptions,
  state: ResultState,
  layout: ResultLayout,
  prompt: ResultPrompt,
  loadAndRenderActiveTab: () => Promise<void>,
) {
  const personalTabSwitches = new WeakSet<ResultPageContext>();
  function setPersonSummaryBadgeContent(kind: 'user' | 'users', text: string) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('style', 'flex-shrink:0;');

    if (kind === 'user') {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2');
      const c = document.createElementNS(svgNS, 'circle');
      c.setAttribute('cx', '12');
      c.setAttribute('cy', '7');
      c.setAttribute('r', '4');
      svg.append(p, c);
    } else {
      const p1 = document.createElementNS(svgNS, 'path');
      p1.setAttribute('d', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2');
      const c1 = document.createElementNS(svgNS, 'circle');
      c1.setAttribute('cx', '9');
      c1.setAttribute('cy', '7');
      c1.setAttribute('r', '4');
      const p2 = document.createElementNS(svgNS, 'path');
      p2.setAttribute('d', 'M22 21v-2a4 4 0 0 0-3-3.87');
      const p3 = document.createElementNS(svgNS, 'path');
      p3.setAttribute('d', 'M16 3.13a4 4 0 0 1 0 7.75');
      svg.append(p1, c1, p2, p3);
    }

    const label = document.createElement('span');
    label.textContent = text;
    layout.personSummaryBadge.setAttribute('style', 'display:inline-flex;align-items:center;gap:5px;');
    layout.personSummaryBadge.replaceChildren(svg, label);
  }
  function scrollActiveResultTabIntoView() {
    if (typeof requestAnimationFrame === 'undefined') return;
    requestAnimationFrame(() => {
      if (state.disposed) return;
      const activeBtn = layout.chartTabsHost.querySelector<HTMLElement>('.workspace-ui-tab.is-active');
      if (activeBtn && layout.chartTabsHost.scrollWidth > layout.chartTabsHost.clientWidth) {
        layout.chartTabsHost.scrollLeft = Math.max(
          0,
          activeBtn.offsetLeft - layout.chartTabsHost.clientWidth / 2 + activeBtn.clientWidth / 2,
        );
      }
    });
  }
  const chartTabButtons = new Map<Method | 'overview', HTMLButtonElement>();
  let renderedTabMode: ResultPageContext['mode'] | undefined;
  function renderTabsBar() {
    const modeChanged = state.currentCtx?.mode !== renderedTabMode;
    if (modeChanged) {
      layout.chartTabsHost.replaceChildren();
      chartTabButtons.clear();
      renderedTabMode = state.currentCtx?.mode;
    }
    if (!state.currentCtx) return;

    const activeTab = state.isCompatOverviewMode() ? 'overview' : state.currentCtx.activeMethod;
    for (const [id, button] of chartTabButtons) {
      button.classList.toggle('is-active', activeTab === id);
      button.setAttribute('aria-selected', String(activeTab === id));
    }
    scrollActiveResultTabIntoView();

    if (state.currentCtx.mode === 'personal') {
      layout.chartBackBtn.textContent = '← 修改生辰';
      layout.switchCaseBtn.hidden = !options.onOpenSwitchPerson;
      if (state.currentCtx.person) {
        layout.personSummaryBadge.hidden = false;
        setPersonSummaryBadgeContent(
          'user',
          `${state.currentCtx.person.name || '临时排盘'} · ${formatCaseSummary(state.currentCtx.person)} ▾`,
        );
        layout.switchCaseBtn.classList.add('is-redundant-with-badge');
      } else {
        layout.personSummaryBadge.hidden = true;
        layout.switchCaseBtn.classList.remove('is-redundant-with-badge');
      }
      if (!modeChanged) return;
      const preloadTab = (tabId: Method) => {
        if (tabId === 'bazi-ziwei') {
          void import('../multi-hecan').catch(() => {});
        }
        preloadResultWorkspace(tabId);
      };
      const createTabDivider = () => {
        const divider = document.createElement('span');
        divider.className = 'workspace-ui-tab-divider';
        divider.setAttribute('aria-hidden', 'true');
        return divider;
      };
      for (let idx = 0; idx < PERSONAL_CHART_TABS.length; idx += 1) {
        const tab = PERSONAL_CHART_TABS[idx]!;
        if (idx > 0 && tab.group !== PERSONAL_CHART_TABS[idx - 1]?.group) {
          layout.chartTabsHost.appendChild(createTabDivider());
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = state.currentCtx.activeMethod === tab.id;
        btn.className = `workspace-ui-tab ${active ? 'is-active' : ''}`.trim();
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(active));
        chartTabButtons.set(tab.id, btn);
        btn.textContent = tab.shortLabel;
        btn.addEventListener('pointerenter', () => preloadTab(tab.id));
        btn.addEventListener('pointerdown', () => preloadTab(tab.id));
        btn.addEventListener('click', () => {
          const ctx = state.currentCtx;
          if (!ctx || ctx.activeMethod === tab.id) return;
          const person = ctx.person;
          if (person && !person.isTemporary && person.id !== 'temporary') {
            if (!getPersonalCaseById(person.id)) {
              toast.error('此档案已删除，请重新选择命主。');
              return;
            }
            personalTabSwitches.add(ctx);
          }
          ctx.activeMethod = tab.id;
          options.onActiveMethodChange?.(tab.id);
          prompt.divinationCurrentQuestionStrong.textContent =
            state.questionDraft.trim() ||
            (state.isPersonalHecanMode(tab.id) ? state.getHecanDisplayLabel() : (methodLabels[tab.id] ?? '综合排盘分析'));
          renderTabsBar();
          layout.syncLayoutAndMode();
          void loadAndRenderActiveTab();
        });
        layout.chartTabsHost.appendChild(btn);
      }
      scrollActiveResultTabIntoView();
      return;
    }

    if (state.currentCtx.mode === 'compatibility') {
      layout.chartBackBtn.textContent = '← 修改合盘资料';
      layout.switchCaseBtn.hidden = true;
      layout.personSummaryBadge.hidden = false;
      setPersonSummaryBadgeContent(
        'users',
        `${state.currentCtx.person?.name || '命主一'} & ${state.currentCtx.partner?.name || '命主二'}`,
      );
      if (!modeChanged) return;
      const preloadCompatTab = (tabId: Method) => {
        preloadResultWorkspace(tabId);
      };
      const overviewBtn = document.createElement('button');
      overviewBtn.type = 'button';
      overviewBtn.className = `workspace-ui-tab ${state.compatViewMode === 'overview' ? 'is-active' : ''}`.trim();
      overviewBtn.textContent = '综合合盘';
      overviewBtn.setAttribute('role', 'tab');
      overviewBtn.setAttribute('aria-selected', String(state.compatViewMode === 'overview'));
      chartTabButtons.set('overview', overviewBtn);
      overviewBtn.addEventListener('click', () => {
        if (!state.currentCtx || state.compatViewMode === 'overview') return;
        state.compatViewMode = 'overview';
        options.onActiveMethodChange?.(state.currentCtx.activeMethod);
        prompt.divinationCurrentQuestionStrong.textContent = state.questionDraft.trim() || '双人综合合盘';
        renderTabsBar();
        layout.syncLayoutAndMode();
        void loadAndRenderActiveTab();
      });
      layout.chartTabsHost.appendChild(overviewBtn);

      const createCompatDivider = () => {
        const divider = document.createElement('span');
        divider.className = 'workspace-ui-tab-divider';
        divider.setAttribute('aria-hidden', 'true');
        return divider;
      };
      layout.chartTabsHost.appendChild(createCompatDivider());

      for (let idx = 0; idx < COMPATIBILITY_CHART_TABS.length; idx += 1) {
        const tab = COMPATIBILITY_CHART_TABS[idx]!;
        if (idx > 0 && tab.group !== COMPATIBILITY_CHART_TABS[idx - 1]?.group) {
          layout.chartTabsHost.appendChild(createCompatDivider());
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = state.compatViewMode === 'single' && state.currentCtx.activeMethod === tab.id;
        btn.className = `workspace-ui-tab ${active ? 'is-active' : ''}`.trim();
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(active));
        chartTabButtons.set(tab.id, btn);
        btn.textContent = tab.shortLabel;
        btn.addEventListener('pointerenter', () => preloadCompatTab(tab.id));
        btn.addEventListener('pointerdown', () => preloadCompatTab(tab.id));
        btn.addEventListener('click', () => {
          if (!state.currentCtx || (state.compatViewMode === 'single' && state.currentCtx.activeMethod === tab.id)) return;
          state.compatViewMode = 'single';
          state.currentCtx.activeMethod = tab.id;
          options.onActiveMethodChange?.(tab.id);
          prompt.divinationCurrentQuestionStrong.textContent =
            state.questionDraft.trim() || (methodLabels[tab.id] ?? '合盘分析');
          renderTabsBar();
          layout.syncLayoutAndMode();
          void loadAndRenderActiveTab();
        });
        layout.chartTabsHost.appendChild(btn);
      }
      scrollActiveResultTabIntoView();
      return;
    }
  }

  return {
    renderTabsBar,
    hasSwitchedPersonalTab: (ctx: ResultPageContext) => personalTabSwitches.has(ctx),
  };
}

export type ResultTabs = ReturnType<typeof createResultTabs>;
