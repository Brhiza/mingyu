import { methodLabels, type Method } from '../../method-meta';
import { loadStylesheets } from '../../lib/load-stylesheets';
import { preloadCalculateEngine } from '../../workers/calc-runner';
import { preloadBoardCommonCss, preloadVisualBoardAssets } from '../../web-boards';
import { isWebAiEnabled } from '../../web-ai';
import { type ResultPageOptions, type ResultState } from './state';
import type { ResultBoard } from './board';
import type { ResultPrompt } from './prompt';

const RESULT_MAIN_CLASSES = ['is-result-assistant', 'is-result-ai-stage', 'has-mobile-dock'];

let resultCssPromise: Promise<void> | null = null;
function ensureResultCssLoaded(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (!resultCssPromise) {
    resultCssPromise = Promise.all([
      import('../../styles/result-workbench.css?url'),
      import('../../styles/bazi-classics.css?url'),
    ])
      .then((styles) => loadStylesheets(styles.map((style) => style.default)))
      .catch((error) => {
        resultCssPromise = null;
        throw error;
      });
  }
  return resultCssPromise;
}

export function preloadResultPageStyles(): void {
  void ensureResultCssLoaded().catch(() => {});
}

export function preloadResultWorkspace(
  method?: Method,
  opts?: { skipCalculator?: boolean },
): void {
  preloadResultPageStyles();
  if (method) {
    if (!opts?.skipCalculator) {
      preloadCalculateEngine(method);
    }
    preloadVisualBoardAssets(method);
  } else {
    preloadBoardCommonCss();
  }
}

export function createResultLayout(
  options: ResultPageOptions,
  state: ResultState,
  board: ResultBoard,
  prompt: ResultPrompt,
) {
  let unbindViewport: (() => void) | undefined;
  let parentMain: Element | null = null;
  let layoutDisposed = false;
  let mobileAssistantOpen = false;
  let desktopAssistantCollapsed = false;
  let desktopAssistantExpanded = false;
  const isMobileViewport = () => typeof window !== 'undefined' && window.innerWidth <= 679;
  function syncParentMainClass() {
    if (layoutDisposed) return;
    const mainEl = options.container.closest('.workspace-main');
    if (mainEl !== parentMain) {
      parentMain?.classList.remove(...RESULT_MAIN_CLASSES);
      parentMain = mainEl;
    }
    if (!mainEl) return;
    const isVisible = !options.container.hidden;
    const isMinglu = state.currentCtx?.mode !== 'divination' && state.currentCtx?.activeMethod === 'minglu';
    const isHecan = state.isPersonalHecanMode();
    const isAssistantImmersive =
      isVisible && isMobileViewport() && mobileAssistantOpen && !isMinglu && !isHecan;
    const hasMobileDock = isVisible && isMobileViewport() && !isMinglu && !isHecan;
    mainEl.classList.toggle('is-result', isVisible);
    mainEl.classList.toggle('is-result-assistant', isAssistantImmersive);
    mainEl.classList.toggle('is-result-ai-stage', isAssistantImmersive && isWebAiEnabled());
    mainEl.classList.toggle('has-mobile-dock', hasMobileDock);
  }
  const visibilityObserver = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => {
    syncParentMainClass();
  });
  visibilityObserver?.observe(options.container, { attributes: true, attributeFilter: ['hidden'] });

  const aiAnswerWorkbench = document.createElement('div');
  aiAnswerWorkbench.className = 'workspace-ai-layout is-answer-workbench';
  const aiChatSurface = document.createElement('section');
  aiChatSurface.className = 'workspace-ui-surface panel-ai-chat is-workspace-chat';
  const aiWorkbenchHeader = document.createElement('div');
  aiWorkbenchHeader.className = 'ai-workbench-header';
  const aiWorkbenchHeading = document.createElement('div');
  aiWorkbenchHeading.className = 'ai-workbench-heading';
  const aiWorkbenchTitle = document.createElement('h3');
  aiWorkbenchTitle.textContent = 'AI 对话解读';
  aiWorkbenchHeading.append(aiWorkbenchTitle);
  const aiHeaderCopyHost = document.createElement('div');
  aiHeaderCopyHost.className = 'ai-workbench-header-actions';
  const aiExpandToggleBtn = document.createElement('button');
  aiExpandToggleBtn.type = 'button';
  aiExpandToggleBtn.className = 'workspace-ui-button is-secondary is-small workspace-ai-expand-btn';
  aiExpandToggleBtn.textContent = '放大';
  aiExpandToggleBtn.setAttribute('aria-label', '放大对话');
  aiExpandToggleBtn.addEventListener('click', () => {
    desktopAssistantExpanded = !desktopAssistantExpanded;
    if (desktopAssistantExpanded) {
      desktopAssistantCollapsed = false;
    }
    syncLayoutAndMode();
    prompt.syncGuideState();
  });
  aiWorkbenchHeader.append(aiWorkbenchHeading, aiHeaderCopyHost);
  const aiContextBar = document.createElement('div');
  aiContextBar.className = 'ai-workbench-context-bar';
  const contextExtractHostAi = document.createElement('div');
  aiContextBar.append(contextExtractHostAi);
  const sharedAiMountPoint = document.createElement('div');
  sharedAiMountPoint.className = 'ai-shared-mount';
  aiChatSurface.append(aiWorkbenchHeader, aiContextBar, sharedAiMountPoint);
  aiAnswerWorkbench.appendChild(aiChatSurface);
  const aiStateObserver = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => {
    const panel = sharedAiMountPoint.querySelector('.ai-panel');
    const isActive = Boolean(
      panel && (panel.classList.contains('has-ai-messages') || panel.classList.contains('is-ai-streaming')),
    );
    aiChatSurface.classList.toggle('is-chat-active', isActive);
  });
  aiStateObserver?.observe(sharedAiMountPoint, {
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
    childList: true,
  });
  const chartShell = document.createElement('div');
  chartShell.className = 'page-shell workspace-result-page-shell';
  const chartNavBar = document.createElement('div');
  chartNavBar.className = 'workspace-result-navigation';
  const chartTabsHost = document.createElement('div');
  chartTabsHost.className = 'workspace-ui-tabs';
  chartTabsHost.setAttribute('aria-label', '结果内容');
  chartTabsHost.setAttribute('role', 'tablist');
  const personSummaryBadge = document.createElement('button');
  personSummaryBadge.type = 'button';
  personSummaryBadge.className = 'workspace-result-person-badge';
  personSummaryBadge.title = '点击快速切换档案或修改出生资料';
  personSummaryBadge.hidden = true;
  personSummaryBadge.addEventListener('click', () => {
    if (options.onOpenSwitchPerson && state.currentCtx?.mode === 'personal') {
      options.onOpenSwitchPerson();
      return;
    }
    options.onBackToForm(state.currentCtx?.activeMethod ?? 'bazi', state.currentCtx?.mode, state.getResultViewState());
  });
  const switchCaseBtn = document.createElement('button');
  switchCaseBtn.type = 'button';
  switchCaseBtn.className =
    'workspace-ui-button is-secondary is-small workspace-result-switch-case-btn';
  switchCaseBtn.textContent = '切换档案';
  switchCaseBtn.hidden = true;
  switchCaseBtn.addEventListener('click', () => {
    if (options.onOpenSwitchPerson) {
      options.onOpenSwitchPerson();
    } else {
      options.onBackToForm(state.currentCtx?.activeMethod ?? 'bazi', state.currentCtx?.mode, state.getResultViewState());
    }
  });
  const chartBackBtn = document.createElement('button');
  chartBackBtn.type = 'button';
  chartBackBtn.className = 'workspace-ui-button is-ghost is-small workspace-result-back-btn';
  chartBackBtn.textContent = '← 修改生辰';
  chartBackBtn.addEventListener('click', () => {
    options.onBackToForm(state.currentCtx?.activeMethod ?? 'bazi', state.currentCtx?.mode, state.getResultViewState());
  });
  function createSplitToggleButton(): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'workspace-ui-button is-secondary is-small workspace-result-split-toggle-btn';
    btn.addEventListener('click', () => {
      desktopAssistantCollapsed = !desktopAssistantCollapsed;
      syncLayoutAndMode();
    prompt.syncGuideState();
    });
    return btn;
  }
  const chartSplitToggleBtn = createSplitToggleButton();
  const chartNavActions = document.createElement('div');
  chartNavActions.className = 'workspace-result-nav-actions';
  chartNavActions.append(
    personSummaryBadge,
    switchCaseBtn,
    chartSplitToggleBtn,
    chartBackBtn,
  );
  chartNavBar.append(chartTabsHost, chartNavActions);
  const chartStage = document.createElement('div');
  chartStage.className = 'result-tab-stage workspace-result-split';
  const chartLeftPane = document.createElement('div');
  chartLeftPane.className = 'result-tab-pane workspace-result-chart-pane is-active';
  const singlePanelShell = document.createElement('div');
  singlePanelShell.className = 'single-panel-shell';
  const chartResultSection = document.createElement('section');
  chartResultSection.className = 'workspace-ui-surface is-plain v2-result-chart-surface';
  singlePanelShell.appendChild(chartResultSection);
  chartLeftPane.appendChild(singlePanelShell);
  const chartRightPane = document.createElement('div');
  chartRightPane.className =
    'result-tab-pane workspace-result-assistant-pane is-ai-mode is-active';
  chartRightPane.setAttribute('aria-label', '解读与提示词工作台');
  chartStage.append(chartLeftPane, chartRightPane);
  chartShell.append(chartNavBar, chartStage);
  const divinationPageWrap = document.createElement('div');
  divinationPageWrap.className =
    'page-shell workspace-result-page-shell workspace-divination-result-page';
  divinationPageWrap.hidden = true;
  const divinationPanelShell = document.createElement('div');
  divinationPanelShell.className = 'divination-panel-shell';
  const divinationWorkspace = document.createElement('div');
  divinationWorkspace.className = 'divination-result-workspace is-split';
  const divinationStage = document.createElement('div');
  divinationStage.className = 'divination-result-stage';
  const divinationBoardPane = document.createElement('div');
  divinationBoardPane.className = 'divination-result-board-pane';
  const divinationResultPanel = document.createElement('section');
  divinationResultPanel.className = 'workspace-ui-surface is-plain divination-result-panel';
  const divinationPanelHead = document.createElement('div');
  divinationPanelHead.className = 'workspace-ui-panel-head divination-result-panel-head';
  const divinationPanelTitle = document.createElement('h2');
  divinationPanelTitle.textContent = '占卜排盘';
  const divinationHeadActions = document.createElement('div');
  divinationHeadActions.className = 'divination-result-actions';
  const divinationSplitToggleBtn = createSplitToggleButton();
  const divinationRestartBtn = document.createElement('button');
  divinationRestartBtn.type = 'button';
  divinationRestartBtn.className = 'workspace-ui-button is-secondary is-small';
  divinationRestartBtn.textContent = '重新起卦';
  divinationRestartBtn.addEventListener('click', () => {
    options.onBackToForm(state.currentCtx?.activeMethod ?? 'liuyao', state.currentCtx?.mode, state.getResultViewState());
  });
  divinationHeadActions.append(divinationSplitToggleBtn, divinationRestartBtn);
  divinationPanelHead.append(divinationPanelTitle, divinationHeadActions);
  const divinationBoardBodySlot = document.createElement('div');
  divinationResultPanel.append(divinationPanelHead, divinationBoardBodySlot);
  divinationBoardPane.appendChild(divinationResultPanel);
  const divinationAssistantPane = document.createElement('div');
  divinationAssistantPane.className =
    'divination-result-assistant-pane workspace-result-assistant-pane is-ai-mode';
  const divinationAiCard = document.createElement('div');
  divinationAiCard.className = 'divination-ai-card';
  divinationAssistantPane.appendChild(divinationAiCard);
  divinationStage.append(divinationBoardPane, divinationAssistantPane);
  divinationWorkspace.append(divinationStage);
  divinationPanelShell.appendChild(divinationWorkspace);
  divinationPageWrap.appendChild(divinationPanelShell);
  const mobileAiFabBtn = document.createElement('button');
  mobileAiFabBtn.type = 'button';
  mobileAiFabBtn.className = 'workspace-result-ai-fab';
  mobileAiFabBtn.hidden = true;
  const mobileAiFabSpan = document.createElement('span');
  mobileAiFabSpan.textContent = 'AI';
  mobileAiFabBtn.appendChild(mobileAiFabSpan);
  mobileAiFabBtn.addEventListener('click', () => {
    setMobileAssistantOpen(true);
  });
  const mobileResultDock = document.createElement('div');
  mobileResultDock.className = 'workspace-result-mobile-dock';
  mobileResultDock.hidden = true;
  const dockSeg = document.createElement('div');
  dockSeg.className = 'workspace-result-mobile-dock-seg';
  dockSeg.setAttribute('role', 'tablist');
  dockSeg.setAttribute('aria-label', '盘面与提示词切换');
  const dockBoardBtn = document.createElement('button');
  dockBoardBtn.type = 'button';
  dockBoardBtn.role = 'tab';
  dockBoardBtn.className = 'workspace-result-mobile-dock-tab is-active';
  dockBoardBtn.textContent = '盘面';
  dockBoardBtn.setAttribute('aria-selected', 'true');
  dockBoardBtn.addEventListener('click', () => setMobileAssistantOpen(false));
  const dockPromptBtn = document.createElement('button');
  dockPromptBtn.type = 'button';
  dockPromptBtn.role = 'tab';
  dockPromptBtn.className = 'workspace-result-mobile-dock-tab';
  dockPromptBtn.textContent = '提示词';
  dockPromptBtn.setAttribute('aria-selected', 'false');
  dockPromptBtn.addEventListener('click', () => setMobileAssistantOpen(true));
  dockSeg.append(dockBoardBtn, dockPromptBtn);
  mobileResultDock.append(dockSeg, prompt.dockCopyBtn);
  const foldableAssistantBackBar = document.createElement('div');
  foldableAssistantBackBar.className = 'foldable-assistant-back-bar';
  foldableAssistantBackBar.hidden = true;
  const foldableAssistantBackBtn = document.createElement('button');
  foldableAssistantBackBtn.type = 'button';
  foldableAssistantBackBtn.className = 'workspace-ui-button is-secondary is-small';
  foldableAssistantBackBtn.textContent = '← 返回盘面';
  foldableAssistantBackBtn.addEventListener('click', () => {
    setMobileAssistantOpen(false);
  });
  foldableAssistantBackBar.appendChild(foldableAssistantBackBtn);
  options.container.replaceChildren(chartShell, divinationPageWrap, mobileAiFabBtn, mobileResultDock);
  function syncSplitToggleButtons(visible: boolean, isAi: boolean) {
    const label = desktopAssistantCollapsed ? (isAi ? '展开解读' : '展开侧栏') : '全宽盘面';
    const ariaLabel = desktopAssistantCollapsed
      ? isAi
        ? '展开右侧 AI 解读栏'
        : '展开右侧提示词栏'
      : '收起侧栏以全宽查看盘面';
    for (const btn of [chartSplitToggleBtn, divinationSplitToggleBtn]) {
      btn.hidden = !visible;
      btn.textContent = label;
      btn.setAttribute('aria-pressed', String(!desktopAssistantCollapsed));
      btn.setAttribute('aria-label', ariaLabel);
      btn.classList.toggle('is-active', desktopAssistantCollapsed);
    }
  }
  function syncLayoutAndMode() {
    const isDivination = state.currentCtx?.mode === 'divination';
    const activeMethod = state.currentCtx?.activeMethod ?? 'bazi';
    const mobileMode = isMobileViewport();
    const phoneMode = mobileMode;
    const isAi = isWebAiEnabled();
    const isMinglu = !isDivination && state.currentCtx?.activeMethod === 'minglu';
    const isHecan = state.isPersonalHecanMode();
    const showAssistantOnlyMobile = mobileMode && mobileAssistantOpen && !isMinglu && !isHecan;
    const showDesktopSplitToggle = !mobileMode && (isDivination || (!isMinglu && !isHecan));
    const isDesktopCollapsed = showDesktopSplitToggle && desktopAssistantCollapsed;
    foldableAssistantBackBar.hidden = true;
    syncSplitToggleButtons(showDesktopSplitToggle, isAi);

    prompt.syncContextExtractBar();
    prompt.syncGuideState();

    // 互斥挂载：AI 模式下仅展示对话与背景补充条，不展示复制/外跳提示词控件
    prompt.externalShareBar.classList.toggle('is-inline', isAi);
    if (isAi) {
      aiHeaderCopyHost.replaceChildren();
      if (!mobileMode && !isMinglu && !isHecan) {
        aiExpandToggleBtn.textContent = desktopAssistantExpanded ? '还原' : '放大';
        aiExpandToggleBtn.setAttribute('aria-label', desktopAssistantExpanded ? '还原分栏' : '放大对话');
        aiExpandToggleBtn.setAttribute('aria-pressed', String(desktopAssistantExpanded));
        aiHeaderCopyHost.appendChild(aiExpandToggleBtn);
      }
      if (!contextExtractHostAi.contains(prompt.contextExtractBar)) {
        contextExtractHostAi.appendChild(prompt.contextExtractBar);
      }
    } else {
      desktopAssistantExpanded = false;
      prompt.deliveryCopyBtn.className =
        'workspace-ui-button is-primary is-medium workspace-prompt-delivery-button is-hero-copy';
      if (!prompt.promptHeroCopyHost.contains(prompt.deliveryCopyBtn)) {
        prompt.promptHeroCopyHost.appendChild(prompt.deliveryCopyBtn);
      }
      if (!prompt.promptHeroCopyHost.contains(prompt.externalShareBar)) {
        prompt.promptHeroCopyHost.appendChild(prompt.externalShareBar);
      }
      if (!prompt.contextExtractHostPrompt.contains(prompt.contextExtractBar)) {
        prompt.contextExtractHostPrompt.appendChild(prompt.contextExtractBar);
      }
      if (!prompt.questionComposerHostPrompt.contains(prompt.questionComposerBox)) {
        prompt.questionComposerHostPrompt.appendChild(prompt.questionComposerBox);
      }
    }

    // 挂载 sharedAiPane
    if (options.sharedAiPane && !sharedAiMountPoint.contains(options.sharedAiPane)) {
      sharedAiMountPoint.appendChild(options.sharedAiPane);
      const details = options.sharedAiPane.querySelector<HTMLDetailsElement>('details.ai-panel');
      if (details) details.open = true;
    }

    if (!isDivination) {
      // 命盘模式（个人八大盘 / 合盘）
      chartShell.hidden = false;
      divinationPageWrap.hidden = true;

      if (!chartResultSection.contains(board.chartGridSingle)) {
        chartResultSection.appendChild(board.chartGridSingle);
      }
      if (!chartRightPane.contains(prompt.promptWorkbenchLayout)) {
        chartRightPane.appendChild(prompt.promptWorkbenchLayout);
      }
      if (!chartRightPane.contains(aiAnswerWorkbench)) {
        chartRightPane.appendChild(aiAnswerWorkbench);
      }

      prompt.promptDeliverySection.hidden = false;
      prompt.promptWorkbenchLayout.hidden = isAi;
      aiAnswerWorkbench.hidden = !isAi;

      chartShell.classList.toggle('is-mobile-ai-immersive', showAssistantOnlyMobile && isAi);
      chartNavBar.hidden = showAssistantOnlyMobile;
      chartStage.className = showAssistantOnlyMobile
        ? `result-tab-stage workspace-result-split workspace-result-assistant-stage ${isAi ? 'is-ai-stage' : 'is-prompt-stage'}`
        : 'result-tab-stage workspace-result-split';
      chartStage.classList.toggle('is-minglu-stage', Boolean(isMinglu));
      chartStage.classList.toggle('is-hecan-stage', Boolean(isHecan));
      chartStage.classList.toggle('is-ai-split', isAi && !isMinglu && !isHecan);
      chartStage.classList.toggle(
        'is-assistant-expanded',
        isAi && desktopAssistantExpanded && !mobileMode && !isMinglu && !isHecan,
      );
      chartStage.classList.toggle('is-assistant-collapsed', isDesktopCollapsed);

      const hideChartForExpanded =
        isAi && desktopAssistantExpanded && !mobileMode && !isMinglu && !isHecan;
      chartLeftPane.className = showAssistantOnlyMobile
        ? 'result-tab-pane workspace-result-chart-pane is-inactive'
        : 'result-tab-pane workspace-result-chart-pane is-active';
      chartLeftPane.setAttribute('aria-hidden', String(showAssistantOnlyMobile || hideChartForExpanded));
      chartLeftPane.hidden = hideChartForExpanded;

      if (!chartRightPane.contains(foldableAssistantBackBar)) {
        chartRightPane.prepend(foldableAssistantBackBar);
      }
      const rightInactive = isHecan
        ? false
        : mobileMode
          ? !showAssistantOnlyMobile || Boolean(isMinglu)
          : isDesktopCollapsed;
      chartRightPane.className = `result-tab-pane workspace-result-assistant-pane ${
        isAi ? 'is-ai-mode' : 'is-prompt-mode'
      } ${rightInactive ? 'is-inactive' : 'is-active'}`;
      chartRightPane.hidden = Boolean(isMinglu) || isDesktopCollapsed;
      chartRightPane.setAttribute('aria-hidden', String(Boolean(isMinglu) || rightInactive));
    } else {
      // 占卜结果模式（严格对齐 V1 `DivinationResult.tsx`）
      chartShell.hidden = true;
      divinationPageWrap.hidden = false;

      if (!divinationBoardBodySlot.contains(board.chartGridSingle)) {
        divinationBoardBodySlot.appendChild(board.chartGridSingle);
      }
      if (!divinationAssistantPane.contains(prompt.promptWorkbenchLayout)) {
        divinationAssistantPane.appendChild(prompt.promptWorkbenchLayout);
      }
      if (!divinationAiCard.contains(aiAnswerWorkbench)) {
        divinationAiCard.appendChild(aiAnswerWorkbench);
      }
      if (!divinationAssistantPane.contains(divinationAiCard)) {
        divinationAssistantPane.appendChild(divinationAiCard);
      }

      const isMajorTarot =
        activeMethod === 'tarot' &&
        (state.currentCtx?.initialPayload?.tarot as { deckScope?: string } | undefined)?.deckScope ===
          'major';
      divinationPanelTitle.textContent = isMajorTarot
        ? '大阿卡纳'
        : (methodLabels[activeMethod] ?? '占卜结果')
            .replace(/（(?:基础)?预览）/g, '')
            .replace('住宅风水', '阳宅风水');
      divinationPanelHead.hidden = phoneMode;
      divinationRestartBtn.hidden = phoneMode;
      if (!divinationAssistantPane.contains(foldableAssistantBackBar)) {
        divinationAssistantPane.prepend(foldableAssistantBackBar);
      }
      prompt.promptDeliverySection.hidden = false;
      prompt.promptWorkbenchLayout.hidden = isAi;
      divinationAiCard.hidden = !isAi;
      aiAnswerWorkbench.hidden = !isAi;

      divinationPageWrap.classList.toggle('is-mobile-ai-immersive', showAssistantOnlyMobile && isAi);
      divinationStage.className = showAssistantOnlyMobile
        ? `divination-result-stage workspace-result-assistant-stage ${isAi ? 'is-ai-stage' : 'is-prompt-stage'}`
        : 'divination-result-stage';
      divinationStage.classList.toggle('is-ai-split', isAi);
      divinationStage.classList.toggle(
        'is-assistant-expanded',
        isAi && desktopAssistantExpanded && !mobileMode,
      );
      divinationStage.classList.toggle('is-assistant-collapsed', isDesktopCollapsed);
      divinationWorkspace.className = 'divination-result-workspace is-split';
      const hideDivForExpanded = isAi && desktopAssistantExpanded && !mobileMode;
      divinationBoardPane.className = showAssistantOnlyMobile
        ? 'divination-result-board-pane is-inactive'
        : 'divination-result-board-pane';
      divinationBoardPane.hidden = hideDivForExpanded;
      divinationBoardPane.setAttribute('aria-hidden', String(showAssistantOnlyMobile || hideDivForExpanded));

      const divRightInactive = mobileMode ? !showAssistantOnlyMobile : isDesktopCollapsed;
      divinationAssistantPane.className = `divination-result-assistant-pane workspace-result-assistant-pane ${
        isAi ? 'is-ai-mode' : 'is-prompt-mode'
      }${divRightInactive ? ' is-inactive' : ''}`;
      divinationAssistantPane.hidden = isDesktopCollapsed;
      divinationAssistantPane.setAttribute('aria-hidden', String(divRightInactive));
    }

    const showDock = mobileMode && !isMinglu && !isHecan;
    mobileResultDock.hidden = !showDock;
    if (showDock) {
      dockBoardBtn.classList.toggle('is-active', !showAssistantOnlyMobile);
      dockBoardBtn.setAttribute('aria-selected', String(!showAssistantOnlyMobile));
      dockPromptBtn.textContent = isAi ? 'AI 解读' : '提示词';
      dockPromptBtn.classList.toggle('is-active', showAssistantOnlyMobile);
      dockPromptBtn.setAttribute('aria-selected', String(showAssistantOnlyMobile));
    }

    mobileAiFabBtn.hidden = true;

    syncParentMainClass();
  }
  function setMobileAssistantOpen(open: boolean) {
    const isMinglu = state.currentCtx?.mode !== 'divination' && state.currentCtx?.activeMethod === 'minglu';
    const isHecan = state.isPersonalHecanMode();
    const nextOpen = Boolean(open && isMobileViewport() && !isMinglu && !isHecan);
    mobileAssistantOpen = nextOpen;
    syncLayoutAndMode();
    prompt.syncGuideState();
    if (nextOpen && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
    options.onMobileAssistantToggle?.(nextOpen);
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('mingyu:web-ai-changed', () => {
      syncLayoutAndMode();
      prompt.syncGuideState();
    }, state.listenerOptions);
    if (typeof window.matchMedia === 'function') {
      const phoneMql = window.matchMedia('(max-width: 679px)');
      const handleViewportChange = () => {
        syncLayoutAndMode();
        prompt.syncGuideState();
        const isMinglu = state.currentCtx?.mode !== 'divination' && state.currentCtx?.activeMethod === 'minglu';
        const isHecan = state.isPersonalHecanMode();
        options.onMobileAssistantToggle?.(mobileAssistantOpen && isMobileViewport() && !isMinglu && !isHecan);
      };
      phoneMql.addEventListener('change', handleViewportChange);
      unbindViewport = () => phoneMql.removeEventListener('change', handleViewportChange);
    }

    // 手机端结果页左右滑动手势：左滑切「提示词 / AI 解读」，右滑回「盘面」
    window.addEventListener('keydown', (e) => {
      if (!e.defaultPrevented && e.key === 'Escape' && desktopAssistantExpanded) {
        desktopAssistantExpanded = false;
        syncLayoutAndMode();
        prompt.syncGuideState();
      }
    }, state.listenerOptions);
    let swipeStartX = 0;
    let swipeStartY = 0;
    let swipeIgnored = false;
    options.container.addEventListener(
      'touchstart',
      (e) => {
        if (!isMobileViewport() || e.touches.length !== 1) {
          swipeIgnored = true;
          return;
        }
        const touch = e.touches[0]!;
        const target = e.target as Element | null;
        if (
          touch.clientX <= 26 ||
          Boolean(
            target?.closest(
              'input, textarea, select, [data-ui-select-menu="true"], .bazi-table-wrap, .hecan-system-pills, .compat-overview-toggles, .table-scroll, .horary-table-scroll, .workspace-ui-tabs, .minglu-toc-bar, .tarot-arc-fan-scroll, .wb-detail-sheet.is-open',
            ),
          )
        ) {
          swipeIgnored = true;
          return;
        }
        swipeIgnored = false;
        swipeStartX = touch.clientX;
        swipeStartY = touch.clientY;
      },
      { ...state.listenerOptions, passive: true },
    );
    options.container.addEventListener(
      'touchend',
      (e) => {
        if (swipeIgnored || !isMobileViewport() || e.changedTouches.length !== 1) return;
        const isMinglu = state.currentCtx?.mode !== 'divination' && state.currentCtx?.activeMethod === 'minglu';
        const isHecan = state.isPersonalHecanMode();
        if (isMinglu || isHecan) return;
        const touch = e.changedTouches[0]!;
        const dx = touch.clientX - swipeStartX;
        const dy = Math.abs(touch.clientY - swipeStartY);
        if (Math.abs(dx) < 64 || Math.abs(dx) < dy * 1.5) return;
        if (dx < 0 && !mobileAssistantOpen) {
          setMobileAssistantOpen(true);
        } else if (dx > 0 && mobileAssistantOpen) {
          setMobileAssistantOpen(false);
        }
      },
      { ...state.listenerOptions, passive: true },
    );
  }

  function disposeLayout() {
    layoutDisposed = true;
    unbindViewport?.();
    unbindViewport = undefined;
    visibilityObserver?.disconnect();
    aiStateObserver?.disconnect();
    parentMain?.classList.remove(...RESULT_MAIN_CLASSES);
    parentMain = null;
  }

  function resetMobileAssistant() {
    mobileAssistantOpen = false;
    options.onMobileAssistantToggle?.(false);
  }

  return {
    personSummaryBadge,
    chartTabsHost,
    chartBackBtn,
    switchCaseBtn,
    syncLayoutAndMode,
    chartShell,
    divinationPageWrap,
    divinationBoardBodySlot,
    divinationPanelTitle,
    chartResultSection,
    setMobileAssistantOpen,
    disposeLayout,
    resetMobileAssistant,
    isMobileAssistantOpen: () => mobileAssistantOpen,
  };
}

export type ResultLayout = ReturnType<typeof createResultLayout>;
