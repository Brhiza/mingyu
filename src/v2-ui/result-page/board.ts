import { methodLabels, type Method } from '../../method-meta';
import { createBoardDetailBar, createBoardModalTrigger, destroyBoardModal } from '../../web-boards/dom';
import { renderVisualBoard } from '../../web-boards';
import { clearReportView, extractReportSections, hasReportContent, loadReportDigest, renderReportView } from '../../web-report';
import { loadGlobalRules } from '../../web-settings';
import { type PersonalCase } from '../cases-store';
import { closeActiveCustomSelect, createCustomSelect } from '../custom-select';
import { evaluateCompatMethodReadiness, evaluatePersonalMethodReadiness } from '../birth-completeness';
import {
  hasExactBirthTime, isCompatibilityChartMethod, isPersonalChartMethod, resolveSyncYearsRange,
  type CompatibilityChartTabId, type SyncYearsPreset,
} from '../chart-payloads';
import {
  DEFAULT_HECAN_SYSTEMS, HECAN_SYSTEMS, getAvailableHecanSystems, getHecanSystemAvailability,
  saveHecanSystems, toggleHecanSystem, type MultiHecanData,
} from '../multi-hecan-meta';
import { type ResultPageOptions, type ResultState } from './state';

export function createResultBoard(
  options: ResultPageOptions,
  state: ResultState,
  loadAndRenderActiveTab: () => Promise<void>,
) {
  const chartGridSingle = document.createElement('div');
  chartGridSingle.className = 'v2-result-board-stack is-view-all';
  chartGridSingle.setAttribute('data-chart-view', 'all');

  const v2BoardStack = document.createElement('div');
  v2BoardStack.className = 'v2-board-stack-body';
  const loadingBanner = document.createElement('div');
  loadingBanner.className = 'workspace-ui-surface workspace-result-skeleton';
  loadingBanner.hidden = true;
  loadingBanner.setAttribute('role', 'status');
  loadingBanner.setAttribute('aria-label', '正在排盘');
  function showLoadingSkeleton(labelText = '正在排盘计算') {
    loadingBanner.className = 'workspace-ui-surface workspace-result-skeleton';
    loadingBanner.setAttribute('aria-label', labelText);
    loadingBanner.setAttribute('aria-busy', 'true');
    loadingBanner.innerHTML = `
      <div class="skeleton-head">
        <span class="skeleton-block is-title"></span>
        <span class="skeleton-block is-pill"></span>
      </div>
      <div class="skeleton-grid">
        <span class="skeleton-card"></span>
        <span class="skeleton-card"></span>
        <span class="skeleton-card"></span>
        <span class="skeleton-card"></span>
      </div>
      <div class="skeleton-block is-board"></div>
      <div class="skeleton-lines">
        <span class="skeleton-block is-line"></span>
        <span class="skeleton-block is-line is-short"></span>
      </div>
    `;
    loadingBanner.hidden = false;
  }
  function showLoadingError(message: string) {
    loadingBanner.className = 'workspace-ui-surface workspace-result-skeleton is-error';
    loadingBanner.removeAttribute('aria-busy');
    loadingBanner.setAttribute('aria-label', '排盘计算失败');
    loadingBanner.textContent = `排盘计算失败：${message}`;
    loadingBanner.hidden = false;
  }
  const birthCompletenessBanner = document.createElement('div');
  birthCompletenessBanner.setAttribute('style',
    'display:none;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;margin-bottom:8px;border-radius:10px;border:1px solid var(--border-soft);background:var(--surface-soft);font-size:12.5px;flex-wrap:wrap;');
  birthCompletenessBanner.hidden = true;
  const birthCompletenessText = document.createElement('span');
  birthCompletenessText.setAttribute('style', 'color:var(--text-secondary);line-height:1.45;');
  const birthCompletenessAction = document.createElement('button');
  birthCompletenessAction.type = 'button';
  birthCompletenessAction.className = 'workspace-ui-button is-secondary is-small';
  birthCompletenessAction.textContent = '补齐资料';
  birthCompletenessAction.addEventListener('click', () => {
    options.onBackToForm(state.currentCtx?.activeMethod ?? 'bazi', state.currentCtx?.mode, state.getResultViewState());
  });
  birthCompletenessBanner.append(birthCompletenessText, birthCompletenessAction);
  function syncBirthCompletenessBanner(method: Method) {
    let bannerText: string | null = null;
    if (state.currentCtx?.mode === 'personal' && state.currentCtx.person && isPersonalChartMethod(method)) {
      bannerText = evaluatePersonalMethodReadiness(state.currentCtx.person, method).bannerText;
    } else if (state.currentCtx?.mode === 'compatibility' && state.currentCtx.person && state.currentCtx.partner) {
      const target: CompatibilityChartTabId | 'overview' = state.isCompatOverviewMode()
        ? 'overview'
        : isCompatibilityChartMethod(method)
          ? method
          : 'bazi-synastry';
      bannerText = evaluateCompatMethodReadiness(state.currentCtx.person, state.currentCtx.partner, target).bannerText;
    }
    if (bannerText) {
      birthCompletenessText.textContent = bannerText;
      birthCompletenessBanner.hidden = false;
      if (birthCompletenessBanner.style) birthCompletenessBanner.style.display = 'flex';
    } else {
      birthCompletenessBanner.hidden = true;
      if (birthCompletenessBanner.style) birthCompletenessBanner.style.display = 'none';
    }
  }
  const boardContainer = document.createElement('div');
  boardContainer.className = 'board-view';
  const reportDetails = document.createElement('details');
  reportDetails.className = 'report-details workspace-ui-surface is-collapsible';
  reportDetails.open = true;
  const reportHeading = document.createElement('summary');
  reportHeading.className = 'v2-report-section-heading';
  reportHeading.textContent = '详细报告';
  const reportContainer = document.createElement('div');
  reportContainer.className = 'v2-report-section-body';
  reportDetails.append(reportHeading, reportContainer);

  const chartInteractiveBar = document.createElement('div');
  chartInteractiveBar.className = 'workspace-ui-inline-controls v2-chart-interactive-bar';
  chartInteractiveBar.hidden = true;
  function renderFlowYearControls(labelText: string, defaultLabel: string) {
    const wrap = document.createElement('div');
    wrap.className = 'workspace-ui-inline-field is-flow-year-field';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = labelText;

    const minY = Math.min(state.flowCurrentYear - 10, state.selectedFlowYear ?? state.flowCurrentYear);
    const maxY = Math.max(state.flowCurrentYear + 15, state.selectedFlowYear ?? state.flowCurrentYear);
    const flowYearOptions: Array<{ value: string; label: string }> = [
      { value: '', label: defaultLabel },
    ];
    for (let y = minY; y <= maxY; y += 1) {
      flowYearOptions.push({ value: String(y), label: `${y} 年` });
    }

    const stepYear = (delta: number) => {
      const base = state.selectedFlowYear ?? state.flowCurrentYear;
      const next = Math.min(2100, Math.max(1900, base + delta));
      state.selectedFlowYear = next;
      void loadAndRenderActiveTab();
    };

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'workspace-ui-button is-secondary is-small v2-flow-step-btn';
    prevBtn.setAttribute('aria-label', '上一年');
    prevBtn.innerHTML = '<span class="v2-flow-step-full">← 上一年</span><span class="v2-flow-step-short" aria-hidden="true">‹</span>';
    prevBtn.addEventListener('click', () => stepYear(-1));

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'workspace-ui-button is-secondary is-small v2-flow-step-btn';
    nextBtn.setAttribute('aria-label', '下一年');
    nextBtn.innerHTML = '<span class="v2-flow-step-full">下一年 →</span><span class="v2-flow-step-short" aria-hidden="true">›</span>';
    nextBtn.addEventListener('click', () => stepYear(1));

    const selectEl = createCustomSelect({
      ariaLabel: '选择推运年份',
      variant: 'compact',
      value: state.selectedFlowYear === null ? '' : String(state.selectedFlowYear),
      options: flowYearOptions,
      onChange: (val) => {
        state.selectedFlowYear = val ? Number(val) : null;
        void loadAndRenderActiveTab();
      },
    });

    wrap.append(labelSpan, prevBtn, selectEl, nextBtn);
    chartInteractiveBar.appendChild(wrap);
  }
  function renderSyncYearsControls(method: Method) {
    const baseYear = state.selectedFlowYear ?? state.flowCurrentYear;
    const fmt = (preset: SyncYearsPreset, title: string) => {
      const r = resolveSyncYearsRange(preset, baseYear);
      return r ? `${title}（${r.startYear}–${r.endYear}）` : title;
    };
    const wrap = document.createElement('div');
    wrap.className = 'workspace-ui-inline-field';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = method === 'astrolabe-synastry' ? '多年行运同步' : '多年流年同步';

    const presets: Array<{ value: SyncYearsPreset; label: string }> = [
      { value: 'none', label: '不开启' },
      { value: 'next3', label: fmt('next3', '未来 3 年') },
      { value: 'next5', label: fmt('next5', '未来 5 年') },
      { value: 'around5', label: fmt('around5', '前后 5 年') },
      { value: 'next10', label: fmt('next10', '未来 10 年') },
    ];

    const selectEl = createCustomSelect({
      ariaLabel: '选择多年流年同步范围',
      variant: 'compact',
      value: state.selectedSyncYearsPreset,
      options: presets,
      onChange: (val) => {
        state.selectedSyncYearsPreset = (val || 'none') as SyncYearsPreset;
        void loadAndRenderActiveTab();
      },
    });

    wrap.append(labelSpan, selectEl);
    chartInteractiveBar.appendChild(wrap);
  }
  function syncInteractiveControlsBar(method: Method) {
    closeActiveCustomSelect(chartInteractiveBar);
    chartInteractiveBar.replaceChildren();
    const person = state.currentCtx?.person;

    if (state.currentCtx?.mode === 'compatibility') {
      const partner = state.currentCtx.partner;
      if (!person || !partner || !isCompatibilityChartMethod(method)) {
        chartInteractiveBar.hidden = true;
        return;
      }
      const p1Exact = hasExactBirthTime(person);
      const p2Exact = hasExactBirthTime(partner);
      const bothExact = p1Exact && p2Exact;
      const canBaziFortune = bothExact && Boolean(person.gender) && Boolean(partner.gender);

      if (state.isCompatOverviewMode()) {
        const canSync = state.selectedCompatSystems.some((id) => id === 'bazi-synastry'
          ? canBaziFortune : bothExact && (id === 'ziwei-synastry' || id === 'astrolabe-synastry'));
        const canSwitchYear = canSync || state.selectedCompatSystems.some((id) =>
          id === 'maya' || id === 'suyao' || id === 'human-design' || (id === 'vedic' && bothExact));
        if (canSwitchYear) renderFlowYearControls('流年参考年份', `当前默认（${state.flowCurrentYear} 年）`);
        if (canSync) renderSyncYearsControls('bazi-synastry');
        chartInteractiveBar.hidden = chartInteractiveBar.childElementCount === 0;
        return;
      }

      if (method === 'bazi-synastry') {
        if (!canBaziFortune) {
          const hint = document.createElement('span');
          hint.className = 'workspace-ui-inline-hint';
          hint.textContent = '需双方精确时辰与性别';
          chartInteractiveBar.appendChild(hint);
          chartInteractiveBar.hidden = false;
          return;
        }
        renderFlowYearControls('流年参考年份', `当前默认（${state.flowCurrentYear} 年）`);
        renderSyncYearsControls(method);
        chartInteractiveBar.hidden = false;
        return;
      }

      if (method === 'ziwei-synastry') {
        if (p1Exact && p2Exact) {
          renderFlowYearControls('流年参考年份', `当前默认（${state.flowCurrentYear} 年）`);
          renderSyncYearsControls(method);
        }
        chartInteractiveBar.hidden = chartInteractiveBar.childElementCount === 0;
        return;
      }

      if (method === 'astrolabe-synastry' && p1Exact && p2Exact) {
        renderFlowYearControls('流年行运切片', '仅看本命合盘');
        renderSyncYearsControls(method);
        chartInteractiveBar.hidden = false;
        return;
      }

      if (method === 'vedic' && p1Exact && p2Exact) {
        renderFlowYearControls('流年参考年份', `当前默认（${state.flowCurrentYear} 年）`);
        chartInteractiveBar.hidden = false;
        return;
      }
    }

    const canSwitchWithoutExactClock = method === 'human-design' || method === 'maya' || method === 'suyao';
    if (!person || (state.currentCtx?.mode !== 'personal' && !(state.currentCtx?.mode === 'compatibility' && canSwitchWithoutExactClock))) {
      chartInteractiveBar.hidden = true;
      return;
    }

    if (method === 'bazi-ziwei') {
      const canHecanFlow = HECAN_SYSTEMS.some(({ id, supportsFlowYear }) =>
        supportsFlowYear && state.selectedHecanSystems.includes(id) &&
        (id === 'suyao' || hasExactBirthTime(person)));
      if (canHecanFlow) {
        renderFlowYearControls('流年参考年份', `当前默认（${state.flowCurrentYear} 年）`);
      }
      chartInteractiveBar.hidden = chartInteractiveBar.childElementCount === 0;
      return;
    }

    const canSwitchFlow =
      canSwitchWithoutExactClock ||
      method === 'ziwei' ||
      method === 'astrolabe' ||
      method === 'qizheng' ||
      method === 'vedic';

    if (!canSwitchFlow || (!canSwitchWithoutExactClock && !hasExactBirthTime(person))) {
      chartInteractiveBar.hidden = true;
      return;
    }

    const isSlice = method === 'astrolabe' || method === 'qizheng';
    renderFlowYearControls(
      isSlice ? '流年推运切片' : '流年参考年份',
      isSlice ? '仅看本命盘' : `当前默认（${state.flowCurrentYear} 年）`,
    );
    chartInteractiveBar.hidden = false;
  }
  function renderHecanConfigPanel(person: PersonalCase, data?: MultiHecanData | null) {
    const hecanPolicy = loadGlobalRules().hecan.missingLocationPolicy;
    const availableIds = getAvailableHecanSystems(person, { missingLocationPolicy: hecanPolicy });
    const allAvailableSelected =
      availableIds.length > 0 && availableIds.every((id) => state.selectedHecanSystems.includes(id));

    const panel = document.createElement('section');
    panel.className = 'workspace-ui-surface hecan-config-panel';
    panel.setAttribute('aria-label', '合参术数选择');

    const head = document.createElement('div');
    head.className = 'hecan-config-head';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'hecan-config-title-group';
    const titleEl = document.createElement('h3');
    titleEl.textContent = '合参术数';
    const countPill = document.createElement('span');
    countPill.className = 'hecan-count-pill';
    const activeSelectedCount = state.selectedHecanSystems.filter((id) => availableIds.includes(id)).length;
    countPill.textContent = state.hecanComputing
      ? '计算中…'
      : `已选 ${activeSelectedCount}/${availableIds.length}`;
    titleGroup.append(titleEl, countPill);

    const headActions = document.createElement('div');
    headActions.className = 'hecan-config-actions';

    if (!allAvailableSelected && availableIds.length > 0) {
      const selectAllBtn = document.createElement('button');
      selectAllBtn.type = 'button';
      selectAllBtn.className = 'workspace-ui-button is-secondary is-small hecan-select-all-btn';
      selectAllBtn.textContent = '全选';
      selectAllBtn.addEventListener('click', () => {
        state.selectedHecanSystems = saveHecanSystems(availableIds);
        syncInteractiveControlsBar('bazi-ziwei');
        void loadAndRenderActiveTab();
      });
      headActions.appendChild(selectAllBtn);
    } else if (availableIds.length > 2) {
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'workspace-ui-button is-secondary is-small hecan-select-all-btn';
      resetBtn.textContent = '恢复默认';
      resetBtn.addEventListener('click', () => {
        state.selectedHecanSystems = saveHecanSystems(DEFAULT_HECAN_SYSTEMS);
        syncInteractiveControlsBar('bazi-ziwei');
        void loadAndRenderActiveTab();
      });
      headActions.appendChild(resetBtn);
    }

    head.append(titleGroup, headActions);
    panel.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'hecan-system-grid';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', '选择参与合参的术数');

    for (const sys of HECAN_SYSTEMS) {
      const avail = getHecanSystemAvailability(person, sys.id, { missingLocationPolicy: hecanPolicy });
      const isSelected = state.selectedHecanSystems.includes(sys.id);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.setAttribute('role', 'checkbox');
      chip.setAttribute('aria-checked', String(isSelected && avail.available));
      chip.className = `hecan-system-chip${isSelected && avail.available ? ' is-selected' : ''}${
        !avail.available ? ' is-disabled' : ''
      }`;
      chip.disabled = !avail.available;
      if (!avail.available && avail.reason) {
        chip.title = avail.reason;
      }

      const checkBox = document.createElement('span');
      checkBox.className = 'hecan-system-check';
      checkBox.setAttribute('aria-hidden', 'true');
      if (isSelected && avail.available) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '11');
        svg.setAttribute('height', '11');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.8');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M20 6 9 17l-5-5');
        svg.appendChild(path);
        checkBox.appendChild(svg);
      }

      const labelSpan = document.createElement('span');
      labelSpan.className = 'hecan-system-label';
      labelSpan.textContent = sys.label;

      chip.append(checkBox, labelSpan);

      if (!avail.available && avail.reason) {
        const tag = document.createElement('span');
        tag.className = 'hecan-system-unavail-tag';
        tag.textContent = avail.shortReason ?? avail.reason;
        chip.appendChild(tag);
      } else {
        chip.addEventListener('click', () => {
          const next = toggleHecanSystem(state.selectedHecanSystems, sys.id);
          if (
            next.length === state.selectedHecanSystems.length &&
            next.every((v, i) => v === state.selectedHecanSystems[i])
          ) {
            return;
          }
          state.selectedHecanSystems = saveHecanSystems(next);
          syncInteractiveControlsBar('bazi-ziwei');
          void loadAndRenderActiveTab();
        });
      }

      grid.appendChild(chip);
    }

    panel.appendChild(grid);

    const anchorsList = document.createElement('div');
    anchorsList.className = 'hecan-anchors-list';
    const omittedMap = new Map((data?.omitted ?? []).map((item) => [item.id, item.reason]));

    for (const sysId of state.selectedHecanSystems) {
      const meta = HECAN_SYSTEMS.find((s) => s.id === sysId);
      if (!meta) continue;
      const row = document.createElement('div');
      const omittedReason = omittedMap.get(sysId);
      const anchorText = data?.anchors?.[sysId];
      row.className = `hecan-anchor-row${omittedReason ? ' is-omitted' : ''}`;

      const lbl = document.createElement('span');
      lbl.className = 'hecan-anchor-label';
      lbl.textContent = meta.shortLabel;

      const val = document.createElement('span');
      val.className = 'hecan-anchor-text';
      if (omittedReason) {
        val.textContent = omittedReason;
      } else if (anchorText) {
        val.textContent = anchorText;
      } else if (state.hecanComputing) {
        val.textContent = '排盘计算中…';
      } else {
        val.textContent = '已就绪';
      }

      row.append(lbl, val);
      anchorsList.appendChild(row);
    }

    if (anchorsList.childElementCount > 0) {
      panel.appendChild(anchorsList);
    }

    const badgeItems: Array<{ text: string; tone: 'good' | 'warn' | 'neutral' }> = [];
    if (data?.corroboration) {
      if (data.corroboration.shaYao.isHarmonized) {
        badgeItems.push({ text: '煞刃相济', tone: 'good' });
      }
      if (data.corroboration.guiRen.isDoubleBlessed) {
        badgeItems.push({ text: '贵星并见', tone: 'good' });
      }
    }
    if (data?.crossResonance) {
      if (data.crossResonance.resonances.length > 0) {
        badgeItems.push({
          text: `八字×紫微同向 ${data.crossResonance.resonances.length} 项`,
          tone: 'good',
        });
      }
      if (data.crossResonance.divergences.length > 0) {
        badgeItems.push({
          text: `八字×紫微张力 ${data.crossResonance.divergences.length} 项`,
          tone: 'warn',
        });
      }
    }

    if (badgeItems.length > 0) {
      const resBar = document.createElement('div');
      resBar.className = 'hecan-resonance-bar';
      for (const item of badgeItems) {
        const badge = document.createElement('span');
        badge.className = `hecan-resonance-chip is-${item.tone}`;
        badge.textContent = item.text;
        resBar.appendChild(badge);
      }
      panel.appendChild(resBar);
    }

    const resCount = (data?.crossResonance?.resonances.length ?? 0) + (data?.crossResonance?.divergences.length ?? 0);
    const balCount =
      (data?.corroboration?.crossSystemBalance.resonances.length ?? 0) +
      (data?.corroboration?.crossSystemBalance.tensions.length ?? 0);
    if (data?.corroboration || resCount > 0) {
      const hcBar = createBoardDetailBar([
        createBoardModalTrigger(
          '八字×紫微结构化互证详析',
          '同确切出生时刻的八字×紫微双盘条件对照（其余体系独立呈现）',
          () => {
            const frag = document.createDocumentFragment();
            if (data?.crossResonance && (data.crossResonance.resonances.length > 0 || data.crossResonance.divergences.length > 0)) {
              const sec = document.createElement('div');
              sec.className = 'lr-section';
              const h4 = document.createElement('h4');
              h4.className = 'lr-section-title';
              h4.textContent = `八字×紫微结构化互证与张力核验（${resCount} 项）`;
              const list = document.createElement('div');
              list.className = 'wb-computed-list';
              for (const line of data.crossResonance.resonances) {
                const card = document.createElement('div');
                card.className = 'wb-computed-item is-good';
                const strong = document.createElement('strong');
                strong.className = 'wb-computed-title';
                strong.textContent = '八字×紫微同向条件';
                const p = document.createElement('p');
                p.className = 'wb-computed-desc';
                p.textContent = line;
                card.append(strong, p);
                list.append(card);
              }
              for (const line of data.crossResonance.divergences) {
                const card = document.createElement('div');
                card.className = 'wb-computed-item is-bad';
                const strong = document.createElement('strong');
                strong.className = 'wb-computed-title';
                strong.textContent = '八字×紫微张力条件';
                const p = document.createElement('p');
                p.className = 'wb-computed-desc';
                p.textContent = line;
                card.append(strong, p);
                list.append(card);
              }
              sec.append(h4, list);
              frag.append(sec);
            }
            if (data?.corroboration) {
              const c = data.corroboration;
              const sumNote = document.createElement('p');
              sumNote.className = 'wb-note-box';
              sumNote.textContent = `煞曜互证：${c.shaYao.judgment}；贵人互证：${c.guiRen.judgment}`;
              frag.append(sumNote);
              if (balCount > 0) {
                const sec = document.createElement('div');
                sec.className = 'lr-section';
                const h4 = document.createElement('h4');
                h4.className = 'lr-section-title';
                h4.textContent = `八字 × 紫微互证细项（${balCount} 项）`;
                const list = document.createElement('div');
                list.className = 'wb-computed-list';
                for (const item of c.crossSystemBalance.resonances) {
                  const card = document.createElement('div');
                  card.className = 'wb-computed-item is-good';
                  const strong = document.createElement('strong');
                  strong.className = 'wb-computed-title';
                  strong.textContent = `同向 · ${item.topic}`;
                  const p = document.createElement('p');
                  p.className = 'wb-computed-desc';
                  p.textContent = `八字：${item.baziSignal} ｜ 紫微：${item.ziweiSignal}`;
                  card.append(strong, p);
                  list.append(card);
                }
                for (const item of c.crossSystemBalance.tensions) {
                  const card = document.createElement('div');
                  card.className = 'wb-computed-item is-bad';
                  const strong = document.createElement('strong');
                  strong.className = 'wb-computed-title';
                  strong.textContent = `张力 · ${item.topic}`;
                  const p = document.createElement('p');
                  p.className = 'wb-computed-desc';
                  p.textContent = `八字：${item.baziSignal} ｜ 紫微：${item.ziweiSignal}`;
                  card.append(strong, p);
                  list.append(card);
                }
                sec.append(h4, list);
                frag.append(sec);
              }
            }
            return frag;
          },
          resCount + balCount > 0 ? `${resCount + balCount}项` : undefined,
        ),
      ]);
      if (hcBar) panel.appendChild(hcBar);
    }

    boardContainer.replaceChildren(panel);
    boardContainer.hidden = false;
  }
  function attachReportModalTrigger() {
    for (const stale of Array.from(boardContainer.querySelectorAll<HTMLElement>('[data-report-modal-trigger="1"]'))) {
      const parentBar = stale.parentElement;
      destroyBoardModal(stale);
      stale.remove();
      if (parentBar?.classList.contains('wb-detail-actions-bar') && parentBar.childElementCount === 0) {
        parentBar.remove();
      }
    }
    const method = state.currentCtx?.activeMethod;
    if (!method || !state.lastHasBoard || !state.lastHasReport || method === 'minglu' || state.isPersonalHecanMode(method)) {
      return;
    }
    const ctx = state.latestReportContext;
    if (!ctx) return;
    const sections = extractReportSections(ctx.result);
    const btn = createBoardModalTrigger(
      '详细报告与依据',
      '详细报告与推演依据',
      () => {
        const host = document.createElement('div');
        host.className = 'wb-modal-report-host';
        renderReportView(host, ctx.result, ctx);
        if (!ctx.digestLines) {
          void loadReportDigest(ctx.result, ctx.method, ctx.question).then((digestLines) => {
            if (state.latestReportContext !== ctx) return;
            ctx.digestLines = digestLines;
            if (host.isConnected && digestLines.length) renderReportView(host, ctx.result, ctx);
          }).catch(() => {});
        }
        return host;
      },
      sections && sections.length > 0 ? `${sections.length}节` : undefined,
    );
    btn.setAttribute('data-report-modal-trigger', '1');

    const bars = boardContainer.querySelectorAll<HTMLElement>('.wb-detail-actions-bar');
    const lastBar = bars.length > 0 ? bars[bars.length - 1] : undefined;
    if (lastBar) {
      lastBar.append(btn);
      return;
    }
    const bar = createBoardDetailBar([btn]);
    if (!bar) return;
    const singleChild =
      boardContainer.childElementCount === 1 && boardContainer.firstElementChild
        ? boardContainer.firstElementChild
        : undefined;
    if (singleChild && !singleChild.classList.contains('wb-classics-card')) {
      singleChild.append(bar);
    } else {
      boardContainer.append(bar);
    }
  }
  function applyChartViewMode(method: Method) {
    const isMinglu = method === 'minglu';
    const isHecan = state.isPersonalHecanMode(method);
    const isCompatOverview = state.isCompatOverviewMode();

    syncInteractiveControlsBar(method);
    syncBirthCompletenessBanner(method);
    boardContainer.hidden = !state.lastHasBoard;
    reportDetails.hidden = isMinglu || isHecan || isCompatOverview || !state.lastHasReport || state.lastHasBoard;
  }
  async function renderBoardAndReport(
    method: Method, result: unknown, token: number, signal = state.lifetime.signal,
  ): Promise<boolean> {
    const isCurrent = () => !signal.aborted && token === state.computeToken;
    if (!isCurrent()) return false;
    boardContainer.hidden = true;
    reportDetails.hidden = true;
    if (loadingBanner.hidden) {
      showLoadingSkeleton(`正在排盘「${(methodLabels[method] ?? method).replace(/（(?:基础)?预览）/g, '')}」`);
    }

    const renderedBoard = await renderVisualBoard(
      boardContainer, method, result, isCurrent, signal,
    );
    if (!isCurrent()) return false;
    state.lastHasBoard = renderedBoard;
    const question = state.buildComposedQuestion(method);
    const digestLines = method !== 'minglu' && (!renderedBoard || !hasReportContent(result))
      ? await loadReportDigest(result, method, question)
      : undefined;
    if (!isCurrent()) return false;
    const reportOptions = { method, question, digestLines };
    state.lastHasReport = method !== 'minglu' && (renderedBoard
      ? hasReportContent(result, reportOptions)
      : renderReportView(reportContainer, result, reportOptions));
    state.latestReportContext = state.lastHasReport ? { result, ...reportOptions } : null;
    if (renderedBoard || !state.lastHasReport) clearReportView(reportContainer);
    if (state.lastHasReport && !renderedBoard) reportDetails.open = true;
    return true;
  }

  function resetReport() {
    state.lastHasBoard = false;
    state.lastHasReport = false;
    state.latestReportContext = null;
    clearReportView(reportContainer);
    reportDetails.hidden = true;
    chartInteractiveBar.hidden = true;
  }

  function refreshReport(result: unknown, method: Method, question: string, token: number) {
    if (!state.lastHasReport) return;
    const context = { result, method, question };
    state.latestReportContext = context;
    if (!state.lastHasBoard) {
      void loadReportDigest(result, method, question).then((digestLines) => {
        if (token === state.computeToken && state.latestReportContext === context) {
          renderReportView(reportContainer, result, { digestLines });
        }
      }).catch(() => {});
    }
    attachReportModalTrigger();
  }

  v2BoardStack.append(birthCompletenessBanner, loadingBanner, boardContainer, reportDetails);
  chartGridSingle.append(chartInteractiveBar, v2BoardStack);

  return {
    chartGridSingle,
    attachReportModalTrigger,
    boardContainer,
    loadingBanner,
    showLoadingSkeleton,
    applyChartViewMode,
    birthCompletenessBanner,
    syncInteractiveControlsBar,
    showLoadingError,
    renderHecanConfigPanel,
    renderBoardAndReport,
    resetReport,
    refreshReport,
  };
}

export type ResultBoard = ReturnType<typeof createResultBoard>;
