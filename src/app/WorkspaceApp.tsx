import * as React from 'react';
import {
  ChevronLeft, Clock, Compass, Dices, Download, Heart, Home, LayoutGrid, Settings, Sun, User,
} from 'lucide-react';
import { APP_NAME, APP_SEAL_CHAR, MERIT_BOX_URL } from '../brand-config';
import { type DivinationFormMethod } from '../v2-ui/chart-tabs';
import { saveGlobalRules } from '../web-settings';
import { useCasesStore } from './hooks/useCasesStore';
import { applyPwaUpdate } from '../lib/pwa';
import { cn } from '../lib/utils';
import { GlobalCaseSwitcher } from './components/GlobalCaseSwitcher';
import { HomeFortuneBar, HomePage } from './components/HomePage';
import { PortalModalsHost } from './components/PortalModalsHost';
import { PwaStatusBar } from './components/PwaStatusBar';
import { ChunkErrorBoundary, WorkspaceSkeleton } from './components/WorkspaceSkeleton';
import { Toaster } from '../components/ui/toast';
import { preloadDomainAssets } from './preload-scheduler';
import { saveWorkspacePreferences } from './workspace-catalog';
import { isStandaloneHomeMethod } from './workspace-router';
import { useWorkspacePreferences } from './hooks/useWorkspacePreferences';
import { useWorkspaceRouteState } from './hooks/useWorkspaceRouteState';
import { useWorkspaceDialogs } from './hooks/useWorkspaceDialogs';
import { useWorkspaceChat } from './hooks/useWorkspaceChat';
import { useWorkspaceResultState } from './hooks/useWorkspaceResultState';
import { useWorkspaceCaseSelection } from './hooks/useWorkspaceCaseSelection';
import { useWorkspaceNavigation } from './hooks/useWorkspaceNavigation';
import { useWorkspaceResults } from './hooks/useWorkspaceResults';
import { useWorkspaceBrowserNavigation } from './hooks/useWorkspaceBrowserNavigation';
import { useWorkspaceExecution } from './hooks/useWorkspaceExecution';
import { useWorkspaceHistory } from './hooks/useWorkspaceHistory';
import { useWorkspaceAgentNavigation } from './hooks/useWorkspaceAgentNavigation';

const ChartInputView = React.lazy(() => import('./views/ChartInputView'));

const DivinationInputView = React.lazy(() => import('./views/DivinationInputView'));

const UtilitiesView = React.lazy(() => import('./views/UtilitiesView'));

const CasesDrawer = React.lazy(() =>
  import('./components/CasesDrawer').then((m) => ({ default: m.CasesDrawer })),
);

const CasesPage = React.lazy(() =>
  import('./components/CasesDrawer').then((m) => ({ default: m.CasesPage })),
);

const HistoryPage = React.lazy(() =>
  import('./components/HistoryPanel').then((m) => ({ default: m.HistoryPage })),
);

const CaseEditorModal = React.lazy(() =>
  import('./components/CaseEditorModal').then((m) => ({ default: m.CaseEditorModal })),
);

const ChatPage = React.lazy(() =>
  import('./components/ChatPage').then((m) => ({ default: m.ChatPage })),
);

const ConnectPage = React.lazy(() =>
  import('./components/ConnectPage').then((m) => ({ default: m.ConnectPage })),
);

const FortunePage = React.lazy(() =>
  import('./components/FortunePage').then((m) => ({ default: m.FortunePage })),
);

const SettingsModal = React.lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);

const TimeReversePage = React.lazy(() =>
  import('./components/TimeReversePage').then((m) => ({ default: m.TimeReversePage })),
);

const ToolsHubPage = React.lazy(() =>
  import('./components/ToolsHubPage').then((m) => ({ default: m.ToolsHubPage })),
);

const MePage = React.lazy(() =>
  import('./components/MePage').then((m) => ({ default: m.MePage })),
);

const PwaInstallGuideDialog = React.lazy(() =>
  import('./components/PwaInstallGuideDialog').then((m) => ({ default: m.PwaInstallGuideDialog })),
);

const NAV_TAB_APPEARANCE = {
  home: { Icon: Home, compactLabel: '首页', desktop: true, mobile: true },
  fortune: { Icon: Sun, compactLabel: '运势', desktop: true, mobile: false },
  'personal-chart': { Icon: Compass, compactLabel: '命盘', desktop: true, mobile: true },
  divination: { Icon: Dices, compactLabel: '占卜', desktop: true, mobile: true },
  tools: { Icon: LayoutGrid, compactLabel: '工具', desktop: true, mobile: false },
  me: { Icon: User, compactLabel: '我的', desktop: false, mobile: true },
} as const;

export interface WorkspaceAppBridge {
  setAiPrompt: (prompt: {
    text: string;
    followUps?: Array<{ label: string; question: string; reason?: string }>;
  }) => void;
  clearReading: () => void;
}

export interface WorkspaceAppProps {
  bridge: WorkspaceAppBridge;
  sharedAiPane: HTMLElement | null;
}

export function WorkspaceApp({ bridge, sharedAiPane }: WorkspaceAppProps) {
  const props = { bridge, sharedAiPane };
  const appearance = useWorkspacePreferences();
  const { preferences } = appearance;
  const route = useWorkspaceRouteState(preferences);
  const casesStore = useCasesStore();
  const dialogs = useWorkspaceDialogs();
  const chat = useWorkspaceChat(route, casesStore);
  const resultState = useWorkspaceResultState(route);
  const selection = useWorkspaceCaseSelection(casesStore, chat, dialogs, route, resultState);
  const navigation = useWorkspaceNavigation(route, chat, resultState, dialogs, casesStore);
  const results = useWorkspaceResults(props, resultState, preferences, route, navigation, dialogs);
  const browser = useWorkspaceBrowserNavigation(route, resultState, dialogs, preferences, chat, navigation, results);
  const execution = useWorkspaceExecution(resultState, casesStore, navigation, route, results, dialogs, selection);
  const history = useWorkspaceHistory(resultState, dialogs, navigation, route, results, chat, casesStore);
  const agent = useWorkspaceAgentNavigation(resultState, navigation, results, selection, dialogs, route, execution);
  const {
    showSkinLogo, skinLogoUrl, logoLoaded, setLoadedLogoUrl, setFailedLogoUrl, setPreferences,
  } = appearance;
  const {
    activeRoute, activeDomain, preferredPersonalChartTab, currentDivinationMethod, activeFeatureId,
    currentUtilityMainTab, currentNameCharSubTab, compatibilityMethod, isCompatibilityMode, isRangeMode,
    activeMethod, compatRelationship, setCompatRelationship, compatibilityEditSelf, activeDivId,
    activeDivMethod, currentAlmanacSubTab, activeDomainHint, fortuneScope, setFortuneScope,
    setCurrentDivinationMethod, setPreferredPersonalChartTab,
  } = route;
  const {
    chatModeActive, activeAgentSession, agentRunning, agentStatusText, handleAgentSendMessage,
    handleAgentStop, handleAgentNewChat, agentSessions, handleAgentSelectSession,
    handleAgentDeleteSession, handleAgentSelectAttachedCase,
  } = chat;
  const {
    showMobileBottomBar, domainTabs, showMobileBack, handleMobileBack, resolveMobileTitle,
    edgeSwipe,
  } = browser;
  const {
    navigateToRoute, openCustomShortcutTarget, homeVisitRevision,
    selectDivinationMethod, navigateToUtilities,
  } = navigation;
  const {
    handleToggleCasePin,
    handleDeleteCase,
    handleCaseSaved,
    sortedCases, activeStoreCaseId, handleGlobalSelectCase, homeFortunePreview, selectedHomeCase,
    seededPerson,
  } = selection;
  const {
    handleFillCase, closeCasesDrawer, closeCaseEditor, closeSettings, settingsCloseRef, portalModalOpen, parkModalHistoryGuard,
    setCaseEditorState, pwa, handleInstallPwa, openSettings, partnerSeed, rangeScanContext,
    sharedPlaceModal, personWorkspaceRef, personFormReady, chartError, setSettingsOpen,
    setDrawerFillTarget, setDrawerTab, setPartnerSeed,
    setPersonFormReady, timeReverseContext, divinationLatestPayloadRef, shiyueRestorePayload,
    almanacPreset, setAlmanacPreset, drawerTab, drawerFillTarget, caseEditorState, settingsOpen,
    settingsInitialTab, installGuideOpen, setInstallGuideOpen,
  } = dialogs;
  const {
    handleRangeScanComplete,
    handleOpenTimeReverse,
    handleOpenRangeScan,
    handleOpenZhouyiResult,
    openChartForCase, handleChartSubmit, handleApplyShichenFromReverse, executeDivination,
    pendingDivinationQuestionRef, setHomeInstantTimeStandard, setHomeInstantPlace,
  } = execution;
  const {
    handleOpenVisualResultFromAgent, handleApplyLocalAgentRecommendation,
  } = agent;
  const {
    resultOpenGeneration, resultControllerReady, resultStageRef,
  } = resultState;
  const { personalCases, divinationRecords, compatibilityRecords } = casesStore;
  const {
    handleSelectHistoryDivination, handleSelectHistoryCompatibility, handleSelectHistoryChat,
    handleDeleteHistoryRecord,
  } = history;

  const renderBrandSeal = (variant: 'nav' | 'hero' = 'nav') => {
    const imgNode = showSkinLogo && skinLogoUrl ? (
      <img
        src={skinLogoUrl}
        alt=""
        className={cn(
          'absolute inset-0 h-full w-full rounded-[inherit] object-cover transition-opacity duration-200',
          logoLoaded ? 'opacity-100' : 'opacity-0',
        )}
        onLoad={() => setLoadedLogoUrl(skinLogoUrl)}
        onError={() => setFailedLogoUrl(skinLogoUrl)}
      />
    ) : null;

    if (variant === 'hero') {
      return (
        <span
          className={cn(
            'relative inline-flex shrink-0 items-center justify-center overflow-hidden transition-[width,height] duration-150',
            logoLoaded
              ? 'size-24 min-[680px]:size-28 rounded-[26px] border border-[var(--border-soft)] bg-[var(--surface-elevated)] text-transparent shadow-[0_12px_30px_var(--accent-soft-strong)]'
              : 'size-[76px] min-[680px]:size-[88px] rounded-[24px] bg-[var(--accent-strong)] text-[32px] min-[680px]:text-[36px] font-extrabold text-[var(--accent-contrast)] shadow-[0_10px_26px_var(--accent-soft-strong)]',
          )}
          aria-hidden="true"
        >
          <span>{APP_SEAL_CHAR}</span>
          {imgNode}
        </span>
      );
    }
    return (
      <span
        className={cn(
          'workspace-brand-seal relative overflow-hidden',
          logoLoaded && 'is-skin-logo p-0 text-transparent',
        )}
        aria-hidden="true"
      >
        <span>{APP_SEAL_CHAR}</span>
        {imgNode}
      </span>
    );
  };

  const openCaseManager = () => navigateToRoute('cases', { domain: 'cases' });
  const openNewCase = () => setCaseEditorState({ open: true, editingCase: null });
  const renderCaseSwitcher = (variant: 'desktop' | 'rail' | 'mobile') => (
    <GlobalCaseSwitcher
      variant={variant}
      cases={sortedCases}
      activeCaseId={activeStoreCaseId}
      onSelectCase={handleGlobalSelectCase}
      onOpenManage={openCaseManager}
      onNewCase={openNewCase}
    />
  );

  const navTabs = domainTabs.map((tab) => {
    const warm = () => preloadDomainAssets(tab.id, {
      defaultChart: preferredPersonalChartTab,
      defaultDivination: isStandaloneHomeMethod(currentDivinationMethod)
        ? 'liuyao'
        : (currentDivinationMethod as DivinationFormMethod),
    });
    return {
      ...tab,
      ...NAV_TAB_APPEARANCE[tab.id],
      active: activeDomain === tab.id,
      warm,
    };
  });
  const desktopTabs = navTabs.filter((tab) => tab.desktop);
  const closeModalAndNavigate = (close: () => void, navigate: () => void) => {
    parkModalHistoryGuard();
    close();
    navigate();
  };

  const renderNavigationActions = (variant: 'desktop' | 'rail') => {
    const rail = variant === 'rail';
    const buttonClass = rail
      ? 'workspace-rail-util-btn'
      : 'workspace-topbar-action-btn inline-flex items-center gap-1.5';
    const iconClass = rail ? 'h-4 w-4' : 'h-3.5 w-3.5 shrink-0';
    const warmHistory = () => preloadDomainAssets('history');
    const warmSettings = () => preloadDomainAssets('settings');
    return (
      <>
        {renderCaseSwitcher(variant)}
        {MERIT_BOX_URL ? (
          <a
            href={MERIT_BOX_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={rail ? '功德箱' : undefined}
            title={rail ? '功德箱' : undefined}
            className={cn(buttonClass, 'text-[var(--accent-strong)] no-underline')}
          >
            <Heart className={cn(iconClass, 'fill-current')} aria-hidden="true" />
            {rail ? null : <span>功德箱</span>}
          </a>
        ) : null}
        {pwa.canNativeInstall && !pwa.isStandalone ? (
          <button
            type="button"
            aria-label="安装应用"
            title="安装为独立应用"
            className={buttonClass}
            onClick={() => void handleInstallPwa()}
          >
            <Download className={iconClass} aria-hidden="true" />
            {rail ? null : <span className="hidden min-[920px]:inline">安装</span>}
          </button>
        ) : null}
        <button
          type="button"
          aria-label="历史记录"
          title="历史记录"
          aria-current={activeDomain === 'history' ? 'page' : undefined}
          className={cn(buttonClass, activeDomain === 'history' && 'is-active')}
          onPointerEnter={warmHistory}
          onPointerDown={warmHistory}
          onFocus={warmHistory}
          onClick={() => navigateToRoute('history', { domain: 'history' })}
        >
          <Clock className={iconClass} aria-hidden="true" />
          {rail ? null : <span className="hidden min-[920px]:inline">历史</span>}
        </button>
        <button
          type="button"
          aria-label="设置"
          title="设置"
          className={buttonClass}
          onPointerEnter={warmSettings}
          onPointerDown={warmSettings}
          onFocus={warmSettings}
          onClick={() => openSettings('general')}
        >
          <Settings className={iconClass} aria-hidden="true" />
          {rail ? null : <span className="hidden min-[920px]:inline">设置</span>}
        </button>
      </>
    );
  };

  const hasActiveHomeChat =
    activeRoute === 'home' &&
    chatModeActive &&
    Boolean(activeAgentSession && activeAgentSession.messages.length > 0);

  return (
    <div
      className={cn(
        'workspace-shell has-topbar-layout',
        activeRoute === 'result' && 'is-result-view',
        (activeRoute === 'chat' || hasActiveHomeChat) && 'is-chat-view',
        !showMobileBottomBar && 'is-mobile-bottombar-hidden',
      )}
    >
      {/* 1. 桌面端顶栏 */}
      <header className="workspace-topbar" aria-label="桌面端主导航顶栏">
        <div className="workspace-topbar-inner">
          <button
            type="button"
            className="workspace-brand workspace-topbar-brand"
            onClick={() => navigateToRoute('home', { domain: 'home' })}
          >
            {renderBrandSeal()}
            <span className="workspace-topbar-brand-copy">
              <strong>{APP_NAME}</strong>
            </span>
          </button>

          <nav className="workspace-topbar-nav" aria-label="核心功能领域">
            {desktopTabs.map(({ id, label, active, warm, onClick }) => (
              <button
                key={id}
                type="button"
                onPointerEnter={warm}
                onPointerDown={warm}
                onFocus={warm}
                onClick={onClick}
                aria-current={active ? 'page' : undefined}
                className={cn('workspace-topbar-tab', active && 'is-active')}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="workspace-topbar-actions">
            {renderNavigationActions('desktop')}
          </div>
        </div>
      </header>

      {/* 1.5 折叠屏左侧原生导航轨 (680px ~ 1023px) */}
      <aside className="workspace-foldable-rail" aria-label="折叠屏侧边导航轨">
        <button
          type="button"
          className="workspace-foldable-rail-brand"
          aria-label="返回首页"
          title={APP_NAME}
          onClick={() => navigateToRoute('home', { domain: 'home' })}
        >
          {renderBrandSeal()}
        </button>

        <nav className="workspace-foldable-rail-nav" aria-label="核心功能领域">
          {desktopTabs.map(({ id, label, compactLabel, active, Icon, warm, onClick }) => (
            <button
              key={id}
              type="button"
              onPointerEnter={warm}
              onPointerDown={warm}
              onFocus={warm}
              onClick={onClick}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              className={cn('workspace-rail-tab', active && 'is-active')}
            >
              <span className="workspace-rail-mark" aria-hidden="true">
                <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.8} />
              </span>
              <span className="workspace-rail-label">{compactLabel}</span>
            </button>
          ))}
        </nav>

        <div className="workspace-foldable-rail-footer">
          {renderNavigationActions('rail')}
        </div>
      </aside>

      {/* 2. 移动端顶栏 */}
      <header className="workspace-mobile-header">
        <div className="workspace-mobile-header-left">
          {showMobileBack ? (
            <button
              type="button"
              className="workspace-mobile-back"
              aria-label={activeRoute === 'result' ? '返回修改' : '返回上一页'}
              onClick={handleMobileBack}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              className="workspace-mobile-brand-btn"
              aria-label="返回首页"
              onClick={() => navigateToRoute('home', { domain: 'home' })}
            >
              {renderBrandSeal()}
            </button>
          )}
          <strong className="workspace-mobile-header-title">{resolveMobileTitle()}</strong>
        </div>

        <div className="workspace-mobile-header-right">
          {MERIT_BOX_URL ? (
            <a
              href={MERIT_BOX_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="mobile-header-merit-box"
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[color-mix(in_srgb,var(--accent)_30%,var(--border-soft))] bg-[var(--accent-soft)] px-2.5 text-[11.5px] font-bold text-[var(--accent-strong)] no-underline"
            >
              <Heart className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
              <span>功德箱</span>
            </a>
          ) : null}
          {renderCaseSwitcher('mobile')}
        </div>
      </header>

      {/* 3. 主画布与固定右侧卡片（右侧卡片停靠在留白区，不挤压主画布位置） */}
      <div className="workspace-body-split">
        <main
          className={cn(
            'workspace-main',
            activeRoute === 'home' && 'is-home',
            activeRoute === 'home' && !hasActiveHomeChat && 'is-home-idle',
            activeRoute === 'result' && 'is-result',
          )}
        >
          {activeRoute === 'home' && !hasActiveHomeChat ? (
            <HomeFortuneBar
              variant="mobile"
              homeFortune={homeFortunePreview}
              activeCase={selectedHomeCase}
              onPreload={() => preloadDomainAssets('fortune')}
              onClick={() => openCustomShortcutTarget('fortune')}
            />
          ) : null}
          <div className="workspace-page">
            <ChunkErrorBoundary
              resetKey={`${activeRoute}:${activeFeatureId}:${currentUtilityMainTab}:${currentNameCharSubTab}`}
            >
              <React.Suspense fallback={<WorkspaceSkeleton variant="page" />}>
                {activeRoute !== 'result' ? (
                  <div
                    key={`route:${activeRoute}`}
                    className={cn(
                      activeRoute === 'home' ||
                        activeRoute === 'chart-input' ||
                        activeRoute === 'divination-input' ||
                        activeRoute === 'me'
                        ? 'ws-fade-in'
                        : 'max-[679px]:ws-app-push ws-view-enter',
                      'w-full min-w-0',
                    )}
                  >
                    {/* 首页 */}
                    {activeRoute === 'home' ? (
              <HomePage
                caseCount={personalCases.length}
                activeCase={selectedHomeCase}
                homeFortune={homeFortunePreview}
                homeVisitRevision={homeVisitRevision}
                onOpenCaseChart={openChartForCase}
                agentChat={
                  activeAgentSession
                    ? {
                        session: activeAgentSession,
                        cases: personalCases,
                        isRunning: agentRunning,
                        statusText: agentStatusText,
                        onlineAiActive: chatModeActive,
                        brandSeal: renderBrandSeal('hero'),
                        onSendMessage: handleAgentSendMessage,
                        onStop: handleAgentStop,
                        onNewChat: handleAgentNewChat,
                        onSelectAttachedCase: (caseId) => {
                          handleGlobalSelectCase(caseId);
                        },
                        onOpenConnect: () => openSettings('ai'),
                        onOpenVisualResult: (trace) => {
                          void handleOpenVisualResultFromAgent(trace);
                        },
                        onApplyLocalAgentRecommendation: handleApplyLocalAgentRecommendation,
                      }
                    : undefined
                }
                onOpenChartInput={(mode) => {
                  if (mode === 'compat') {
                    navigateToRoute('chart-input', {
                      featureId: 'compatibility',
                      method: compatibilityMethod,
                      domain: 'personal-chart',
                    });
                  } else {
                    navigateToRoute('chart-input', {
                      featureId: preferredPersonalChartTab,
                      method: preferredPersonalChartTab,
                      domain: 'personal-chart',
                    });
                  }
                }}
                onOpenCasesDrawer={openCaseManager}
                onOpenCustomShortcutTarget={openCustomShortcutTarget}
              />
            ) : null}

          {/* 命盘排盘（合并单人排盘与双人合盘） */}
          {activeRoute === 'chart-input' ? (
            <ChartInputView
              isCompatibilityMode={isCompatibilityMode}
              isRangeMode={isRangeMode}
              activeMethod={activeMethod}
              preferredPersonalChartTab={preferredPersonalChartTab}
              compatRelationship={compatRelationship}
              onCompatRelationshipChange={(value) => {
                if (value !== compatRelationship) resultOpenGeneration.invalidate();
                setCompatRelationship(value);
              }}
              seededPerson={isCompatibilityMode ? compatibilityEditSelf ?? seededPerson : seededPerson}
              personalCases={sortedCases}
              partnerSeed={partnerSeed}
              compatibilitySaveChoices={timeReverseContext?.compatibilitySaveChoices}
              rangeScanContext={rangeScanContext}
              sharedPlaceModal={sharedPlaceModal}
              personWorkspaceRef={personWorkspaceRef}
              personFormReady={personFormReady}
              chartError={chartError}
              onOpenCaseChart={openChartForCase}
              onSelectSingleMode={() =>
                navigateToRoute('chart-input', {
                  featureId: preferredPersonalChartTab,
                  method: preferredPersonalChartTab,
                  domain: 'personal-chart',
                })
              }
              onSelectCompatMode={() =>
                navigateToRoute('chart-input', {
                  featureId: 'compatibility',
                  method: compatibilityMethod,
                  domain: 'personal-chart',
                })
              }
              onOpenSettings={() => setSettingsOpen(true)}
              onBackFromRange={() =>
                navigateToRoute('chart-input', {
                  featureId: preferredPersonalChartTab,
                  method: preferredPersonalChartTab,
                  domain: 'personal-chart',
                })
              }
              onRangeScanComplete={handleRangeScanComplete}
              onRequestCasePicker={(role, applyCase) => {
                if (!isCompatibilityMode) {
                  navigateToRoute('cases', { domain: 'cases' });
                  return;
                }
                setDrawerFillTarget({ role, applyCase });
                setDrawerTab('cases');
              }}
              onOpenTimeReverse={handleOpenTimeReverse}
              onOpenRangeScan={handleOpenRangeScan}
              onPartnerSeedChange={setPartnerSeed}
              onPersonFormReady={() => setPersonFormReady(true)}
              onSubmit={() => void handleChartSubmit()}
            />
          ) : null}

          {/* 时辰逆推页 */}
          {activeRoute === 'time-reverse' ? (
            <TimeReversePage
              initialPerson={timeReverseContext?.person ?? seededPerson}
              role={timeReverseContext?.role ?? 'self'}
              birthPlaceModal={sharedPlaceModal}
              onBackToChartInput={() =>
                navigateToRoute('chart-input', {
                  featureId: isCompatibilityMode ? 'compatibility' : preferredPersonalChartTab,
                  method: isCompatibilityMode ? compatibilityMethod : preferredPersonalChartTab,
                  domain: 'personal-chart',
                })
              }
              onApplyShichen={handleApplyShichenFromReverse}
            />
          ) : null}

          {/* 占卜起卦 / 专项数术 */}
          {activeRoute === 'divination-input' ? (
            <DivinationInputView
              activeDivId={activeDivId}
              activeDivMethod={activeDivMethod}
              divinationLatestPayloadRef={divinationLatestPayloadRef}
              pendingQuestionRef={pendingDivinationQuestionRef}
              shiyueRestorePayload={shiyueRestorePayload}
              onNavigateHome={handleMobileBack}
              onOpenConnect={() => openSettings('ai')}
              onSelectMethod={selectDivinationMethod}
              onExecuteDivination={(m, submitted) => {
                void executeDivination(m, submitted);
              }}
            />
          ) : null}

          {/* 择吉字理（合并择吉风水与字理词典） */}
          {activeRoute === 'utilities' ? (
            <UtilitiesView
              currentUtilityMainTab={currentUtilityMainTab}
              currentAlmanacSubTab={currentAlmanacSubTab}
              currentNameCharSubTab={currentNameCharSubTab}
              personalCases={personalCases}
              almanacPreset={almanacPreset}
              divinationLatestPayloadRef={divinationLatestPayloadRef}
              onNavigateHome={handleMobileBack}
              onNavigateToUtilities={navigateToUtilities}
              onOpenAlmanacPreset={(topic, participants) => {
                setAlmanacPreset({
                  topic,
                  participants,
                  nonce: Date.now(),
                });
                navigateToUtilities('almanac');
              }}
              onExecuteDivination={executeDivination}
              onOpenZhouyiResult={handleOpenZhouyiResult}
            />
          ) : null}

          {/* AI 会话详情页（从历史记录打开） */}
          {activeRoute === 'chat' && activeAgentSession ? (
            <ChatPage
              sessions={agentSessions}
              activeSession={activeAgentSession}
              cases={personalCases}
              isRunning={agentRunning}
              statusText={agentStatusText}
              brandSeal={renderBrandSeal('hero')}
              onSelectSession={handleAgentSelectSession}
              onDeleteSession={handleAgentDeleteSession}
              onNewChat={handleAgentNewChat}
              onSendMessage={handleAgentSendMessage}
              onStop={handleAgentStop}
              onSelectAttachedCase={handleAgentSelectAttachedCase}
              onOpenConnect={() => openSettings('ai')}
              onOpenVisualResult={(trace) => {
                void handleOpenVisualResultFromAgent(trace);
              }}
              onBack={() =>
                navigateToRoute(
                  activeDomainHint === 'history' ? 'history' : 'home',
                  { domain: activeDomainHint === 'history' ? 'history' : 'home' },
                )
              }
            />
          ) : null}

          {/* 历史记录独立页 */}
          {activeRoute === 'history' ? (
            <HistoryPage
              divinationRecords={divinationRecords}
              compatibilityRecords={compatibilityRecords}
              agentSessions={agentSessions}
              onSelectDivination={handleSelectHistoryDivination}
              onSelectCompatibility={handleSelectHistoryCompatibility}
              onSelectChatSession={handleSelectHistoryChat}
              onDeleteRecord={handleDeleteHistoryRecord}
            />
          ) : null}

          {/* 个人档案独立页 */}
          {activeRoute === 'cases' ? (
            <CasesPage
              cases={personalCases}
              activeCaseId={activeStoreCaseId}
              onSelectActiveCase={handleGlobalSelectCase}
              onNewCase={openNewCase}
              onEditCase={(record) => setCaseEditorState({ open: true, editingCase: record })}
              onOpenChart={openChartForCase}
              onTogglePin={handleToggleCasePin}
              onDeleteCase={handleDeleteCase}
            />
          ) : null}

          {/* 运势模块（日运 · 月运 · 年运） */}
          {activeRoute === 'fortune' ? (
            <FortunePage
              cases={personalCases}
              initialCaseId={activeStoreCaseId}
              scope={fortuneScope}
              onScopeChange={(nextScope) => {
                setFortuneScope(nextScope);
                navigateToRoute('fortune', {
                  featureId: 'fortune',
                  method: 'fortune',
                  domain: 'fortune',
                  fortuneScope: nextScope,
                  historyMode: 'replace',
                });
              }}
              onSelectCase={handleGlobalSelectCase}
              onNewCase={openNewCase}
              onEditCase={(record) => setCaseEditorState({ open: true, editingCase: record })}
              onOpenConnect={() => openSettings('ai')}
              onBackHome={() => navigateToRoute('home', { domain: 'home' })}
            />
          ) : null}

          {/* 工具箱平铺页 */}
          {activeRoute === 'tools' ? (
            <ToolsHubPage onOpenShortcut={openCustomShortcutTarget} />
          ) : null}

          {/* 移动端个人中心（我的） */}
          {activeRoute === 'me' ? (
            <MePage
              activeCase={selectedHomeCase}
              caseCount={personalCases.length}
              historyCount={
                divinationRecords.length + compatibilityRecords.length + agentSessions.length
              }
              aiActive={chatModeActive}
              meritBoxUrl={MERIT_BOX_URL || undefined}
              pwaIsStandalone={pwa.isStandalone}
              pwaUpdateAvailable={pwa.updateAvailable}
              onInstallPwa={() => void handleInstallPwa()}
              onApplyPwaUpdate={() => applyPwaUpdate()}
              onOpenCases={openCaseManager}
              onNewCase={openNewCase}
              onOpenCaseChart={openChartForCase}
              onOpenHistory={() => navigateToRoute('history', { domain: 'history' })}
              onOpenTools={() => navigateToRoute('tools', { domain: 'me' })}
              onOpenFortune={() =>
                navigateToRoute('fortune', {
                  featureId: 'fortune',
                  method: 'fortune',
                  domain: 'fortune',
                })
              }
              onOpenConnect={() => openSettings('ai')}
              onOpenSettings={() => openSettings('general')}
              onOpenAbout={() => openSettings('about')}
            />
          ) : null}

          {/* AI 连接 */}
          {activeRoute === 'connect' ? (
            <ConnectPage
              onNavigateHome={handleMobileBack}
            />
          ) : null}
                  </div>
                ) : null}

          {/* 全宽结果页 */}
          {activeRoute === 'result' && !resultControllerReady ? (
            <WorkspaceSkeleton variant="page" />
          ) : null}
          <div
            ref={resultStageRef}
            hidden={activeRoute !== 'result' || !resultControllerReady}
            className={cn(
              'workspace-result-stage-host w-full min-w-0',
              activeRoute === 'result' && resultControllerReady && 'ws-view-enter',
            )}
          />
            </React.Suspense>
            </ChunkErrorBoundary>
            <footer className="workspace-global-footer" aria-label="免责声明">
              <span>传统文化数术与文化娱乐参考，不作为医疗、法律或重大决策依据</span>
              <span aria-hidden="true" className="mx-1.5 opacity-45">
                ·
              </span>
              <button
                type="button"
                onClick={() => openSettings('about')}
                className="border-0 bg-transparent p-0 text-inherit underline-offset-2 cursor-pointer hover:text-[var(--text-secondary)] hover:underline"
              >
                关于
              </button>
            </footer>
        </div>
        </main>

        {/* 5. 表单内「从档案调取」临时抽屉选择器（仅在请求填表时按需加载） */}
        {drawerTab === 'cases' ? (
          <ChunkErrorBoundary resetKey="cases-drawer" modal onReset={closeCasesDrawer}>
            <React.Suspense fallback={null}>
              <CasesDrawer
                open
                onOpenChange={(next) => { if (!next) closeCasesDrawer(); }}
                cases={personalCases}
                fillTarget={drawerFillTarget}
                onNewCase={openNewCase}
                onEditCase={(record) => setCaseEditorState({ open: true, editingCase: record })}
                onFillCase={handleFillCase}
                onOpenChart={(record) => closeModalAndNavigate(closeCasesDrawer, () => openChartForCase(record))}
                onTogglePin={handleToggleCasePin}
                onDeleteCase={handleDeleteCase}
              />
            </React.Suspense>
          </ChunkErrorBoundary>
        ) : null}

      </div>

      {/* 4. 移动端底部主导航栏（4 个核心一级 Tab：首页 · 命盘 · 占卜 · 我的，二级与结果页自动隐藏） */}
      {showMobileBottomBar ? (
        <nav
          className="workspace-mobile-bottombar"
          aria-label="移动端底部主导航"
        >
          {navTabs.filter((tab) => tab.mobile).map(({ id, Icon, compactLabel, active, warm, onClick }) => (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              className={cn('workspace-mobile-bottom-tab', active && 'is-active')}
              onPointerEnter={warm}
              onPointerDown={warm}
              onClick={onClick}
            >
              <span className="workspace-mobile-bottom-mark" aria-hidden="true">
                <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.2 : 1.8} />
              </span>
              <span className="workspace-mobile-bottom-label">{compactLabel}</span>
            </button>
          ))}
        </nav>
      ) : null}

      {/* 7. 个人档案新建 / 编辑弹窗（按需懒加载） */}
      {caseEditorState.open ? (
        <ChunkErrorBoundary resetKey="case-editor" modal onReset={closeCaseEditor}>
          <React.Suspense fallback={null}>
            <CaseEditorModal
              open={caseEditorState.open}
              editingCase={caseEditorState.editingCase}
              birthPlaceModal={sharedPlaceModal}
              onClose={closeCaseEditor}
              onSaved={handleCaseSaved}
            />
          </React.Suspense>
        </ChunkErrorBoundary>
      ) : null}

      {/* 8. 工作台与术数设置弹窗（按需懒加载） */}
      {settingsOpen ? (
        <ChunkErrorBoundary resetKey="settings" modal onReset={closeSettings}>
          <React.Suspense fallback={null}>
            <SettingsModal
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              closeHandlerRef={settingsCloseRef}
              initialTab={settingsInitialTab}
              preferences={preferences}
              birthPlaceModal={sharedPlaceModal}
              onSaveAll={(nextPrefs, nextRules) => {
                const savedPrefs = saveWorkspacePreferences(nextPrefs);
                saveGlobalRules(nextRules);
                setPreferences(savedPrefs);
                setPreferredPersonalChartTab(savedPrefs.defaultChartFeature);
                setCurrentDivinationMethod(savedPrefs.defaultDivinationFeature);
                setHomeInstantTimeStandard(nextRules.time.defaultTimeStandard);
                setHomeInstantPlace({
                  displayName: nextRules.time.defaultPlaceDisplayName,
                  longitude: nextRules.time.defaultPlaceLongitude,
                  latitude: nextRules.time.defaultPlaceLatitude,
                });
              }}
              onOpenAiConnect={() => {
                parkModalHistoryGuard();
                navigateToRoute('connect', { domain: 'connect' });
              }}
              onInstallPwa={() => void handleInstallPwa()}
            />
          </React.Suspense>
        </ChunkErrorBoundary>
      ) : null}

      {/* 8.5 非 Chromium 平台 PWA 安装指引弹窗（按需懒加载） */}
      {installGuideOpen ? (
        <ChunkErrorBoundary resetKey="install-guide" modal onReset={() => setInstallGuideOpen(false)}>
          <React.Suspense fallback={null}>
            <PwaInstallGuideDialog
              open={installGuideOpen}
              onOpenChange={setInstallGuideOpen}
              platform={pwa.installPlatform}
            />
          </React.Suspense>
        </ChunkErrorBoundary>
      ) : null}

      {/* 9. 共享 Radix 弹窗宿主（按需懒加载：出生地点 / 问题灵感 / 术语词典） */}
      {portalModalOpen ? <PortalModalsHost /> : null}
      {edgeSwipe.active ? (
        <div
          aria-hidden="true"
          className="edge-swipe-back-indicator"
          style={{
            opacity: Math.max(0.35, edgeSwipe.progress),
            transform: `translate3d(${Math.round(edgeSwipe.progress * 32)}px, -50%, 0) scale(${
              0.85 + edgeSwipe.progress * 0.2
            })`,
          }}
        >
          <ChevronLeft className="h-5 w-5" />
        </div>
      ) : null}

      <PwaStatusBar />
      <Toaster />
    </div>
  );
}
