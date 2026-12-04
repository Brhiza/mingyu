import { Button } from '../../components/ui/button';
import * as React from 'react';
import { MERIT_BOX_URL } from '../../brand-config';
import { applyPwaUpdate } from '../../lib/pwa';
import { cn } from '../../lib/utils';
import { HomeFortuneBar, HomePage } from '../components/HomePage';
import { ChunkErrorBoundary, WorkspaceSkeleton } from '../components/WorkspaceSkeleton';
import { preloadDomainAssets } from '../preload-scheduler';

import type { useWorkspaceChat } from '../hooks/useWorkspaceChat';
import type { useWorkspaceHistory } from '../hooks/useWorkspaceHistory';
import type { useWorkspaceAgentNavigation } from '../hooks/useWorkspaceAgentNavigation';
import type { useWorkspaceRouteState } from '../hooks/useWorkspaceRouteState';
import type { useCasesStore } from '../hooks/useCasesStore';
import type { useWorkspaceDialogs } from '../hooks/useWorkspaceDialogs';
import type { useWorkspaceResultState } from '../hooks/useWorkspaceResultState';
import type { useWorkspaceCaseSelection } from '../hooks/useWorkspaceCaseSelection';
import type { useWorkspaceNavigation } from '../hooks/useWorkspaceNavigation';
import type { WorkspaceInputRoutesProps } from './WorkspaceInputRoutes';

const WorkspaceInputRoutes = React.lazy(() => import('./WorkspaceInputRoutes').then(({ WorkspaceInputRoutes }) => ({ default: WorkspaceInputRoutes })));
const CasesPage = React.lazy(() => import('../components/CasesDrawer').then(({ CasesPage }) => ({ default: CasesPage })));
const HistoryPage = React.lazy(() => import('../components/HistoryPanel').then(({ HistoryPage }) => ({ default: HistoryPage })));
const ChatPage = React.lazy(() => import('../components/ChatPage').then(({ ChatPage }) => ({ default: ChatPage })));
const ConnectPage = React.lazy(() => import('../components/ConnectPage').then(({ ConnectPage }) => ({ default: ConnectPage })));
const FortunePage = React.lazy(() => import('../components/FortunePage').then(({ FortunePage }) => ({ default: FortunePage })));
const ToolsHubPage = React.lazy(() => import('../components/ToolsHubPage').then(({ ToolsHubPage }) => ({ default: ToolsHubPage })));
const MePage = React.lazy(() => import('../components/MePage').then(({ MePage }) => ({ default: MePage })));

interface WorkspaceCanvasProps extends WorkspaceInputRoutesProps {
  route: WorkspaceInputRoutesProps['route'] & Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeFeatureId' | 'activeDomainHint' | 'fortuneScope' | 'setFortuneScope'>;
  casesStore: WorkspaceInputRoutesProps['casesStore'] & Pick<ReturnType<typeof useCasesStore>,
    'divinationRecords' | 'compatibilityRecords'>;
  dialogs: WorkspaceInputRoutesProps['dialogs'] & Pick<ReturnType<typeof useWorkspaceDialogs>,
    'setCaseEditorState' | 'pwa' | 'handleInstallPwa'>;
  chat: Pick<ReturnType<typeof useWorkspaceChat>,
    'chatModeActive' | 'activeAgentSession' | 'agentRunning' | 'agentStatusText' | 'handleAgentSendMessage' | 'handleAgentStop' | 'handleAgentNewChat' | 'agentSessions' | 'handleAgentSelectSession' | 'handleAgentDeleteSession' | 'handleAgentSelectAttachedCase'
  >;
  resultState: WorkspaceInputRoutesProps['resultState'] & Pick<ReturnType<typeof useWorkspaceResultState>, 'resultControllerReady'>;
  selection: WorkspaceInputRoutesProps['selection'] & Pick<ReturnType<typeof useWorkspaceCaseSelection>,
    'handleToggleCasePin' | 'handleDeleteCase' | 'activeStoreCaseId' | 'handleGlobalSelectCase' | 'homeFortunePreview' | 'selectedHomeCase'>;
  navigation: WorkspaceInputRoutesProps['navigation'] & Pick<ReturnType<typeof useWorkspaceNavigation>,
    'openCustomShortcutTarget' | 'homeVisitRevision'>;
  history: Pick<ReturnType<typeof useWorkspaceHistory>,
    'handleSelectHistoryDivination' | 'handleSelectHistoryCompatibility' | 'handleSelectHistoryChat' | 'handleDeleteHistoryRecord'
  >;
  agent: Pick<ReturnType<typeof useWorkspaceAgentNavigation>,
    'handleOpenVisualResultFromAgent' | 'handleApplyLocalAgentRecommendation'
  >;
  resultWorkbench: React.ReactNode;
  resultMainClassName?: string;
  hasActiveHomeChat: boolean;
  openNewCase: () => void;
  renderBrandSeal: (variant?: 'nav' | 'hero') => React.ReactNode;
}

export function WorkspaceCanvas({
  route, casesStore, dialogs, chat, resultState, selection, navigation, browser, execution, history, agent, resultWorkbench, resultMainClassName, hasActiveHomeChat, openNewCase, renderBrandSeal,
}: WorkspaceCanvasProps) {
  const {
    activeRoute, preferredPersonalChartTab, activeFeatureId, currentUtilityMainTab,
    currentNameCharSubTab, compatibilityMethod, activeDomainHint, fortuneScope,
    setFortuneScope,
  } = route;
  const { personalCases, divinationRecords, compatibilityRecords } = casesStore;
  const {
    setCaseEditorState, pwa, handleInstallPwa, openSettings,
  } = dialogs;
  const {
    chatModeActive, activeAgentSession, agentRunning, agentStatusText,
    handleAgentSendMessage, handleAgentStop, handleAgentNewChat, agentSessions,
    handleAgentSelectSession, handleAgentDeleteSession, handleAgentSelectAttachedCase,
  } = chat;
  const { resultControllerReady } = resultState;
  const {
    handleToggleCasePin, handleDeleteCase, activeStoreCaseId, handleGlobalSelectCase,
    homeFortunePreview, selectedHomeCase,
  } = selection;
  const { navigateToRoute, openCustomShortcutTarget, homeVisitRevision } = navigation;
  const { handleMobileBack } = browser;
  const { openChartForCase } = execution;
  const {
    handleSelectHistoryDivination, handleSelectHistoryCompatibility, handleSelectHistoryChat, handleDeleteHistoryRecord,
  } = history;
  const { handleOpenVisualResultFromAgent, handleApplyLocalAgentRecommendation } = agent;
  const openCaseManager = () => navigateToRoute('cases', { domain: 'cases' });
  const openSettingsAi = () => openSettings('ai');
  const openHistory = () => navigateToRoute('history', { domain: 'history' });
  const openHome = () => navigateToRoute('home', { domain: 'home' });
  const home = activeRoute === 'home';
  const idleHome = home && !hasActiveHomeChat;
  const result = activeRoute === 'result';
  const chatView = activeRoute === 'chat' || hasActiveHomeChat;
  const readyResult = result && resultControllerReady;

  const fortune = (nextScope?: typeof fortuneScope) => navigateToRoute('fortune', {
    featureId: 'fortune', method: 'fortune', domain: 'fortune',
    ...(nextScope && { fortuneScope: nextScope, historyMode: 'replace' }),
  });
  const caseActions = {
    onNewCase: openNewCase,
    onEditCase: (record: (typeof personalCases)[number]) => setCaseEditorState({ open: true, editingCase: record }),
  };
  const chatProps = {
    cases: personalCases, isRunning: agentRunning, statusText: agentStatusText,
    onNewChat: handleAgentNewChat, onSendMessage: handleAgentSendMessage, onStop: handleAgentStop,
    onOpenConnect: openSettingsAi, onOpenVisualResult: (trace: Parameters<typeof handleOpenVisualResultFromAgent>[0]) => {
      void handleOpenVisualResultFromAgent(trace);
    },
  };

  function renderPage() {
    switch (activeRoute) {
      case 'home':
        return <HomePage caseCount={personalCases.length} activeCase={selectedHomeCase} homeFortune={homeFortunePreview}
          homeVisitRevision={homeVisitRevision} onOpenCaseChart={openChartForCase} onOpenCasesDrawer={openCaseManager}
          onOpenCustomShortcutTarget={openCustomShortcutTarget}
          agentChat={activeAgentSession ? {
            ...chatProps, session: activeAgentSession, onlineAiActive: chatModeActive, brandSeal: renderBrandSeal('hero'),
            onSelectAttachedCase: (caseId) => { handleGlobalSelectCase(caseId); },
            onApplyLocalAgentRecommendation: handleApplyLocalAgentRecommendation,
          } : undefined}
          onOpenChartInput={(mode) => navigateToRoute('chart-input', {
            featureId: mode === 'compat' ? 'compatibility' : preferredPersonalChartTab,
            method: mode === 'compat' ? compatibilityMethod : preferredPersonalChartTab,
            domain: 'personal-chart',
          })} />;
      case 'chart-input':
      case 'divination-input':
      case 'utilities':
      case 'time-reverse':
        return <WorkspaceInputRoutes {...{ route, casesStore, dialogs, resultState, selection, navigation, browser, execution }} />;
      case 'chat':
        return activeAgentSession && <ChatPage {...chatProps} brandSeal={renderBrandSeal('hero')} sessions={agentSessions}
          activeSession={activeAgentSession} onSelectSession={handleAgentSelectSession} onDeleteSession={handleAgentDeleteSession}
          onSelectAttachedCase={handleAgentSelectAttachedCase} onBack={activeDomainHint === 'history' ? openHistory : openHome} />;
      case 'history':
        return <HistoryPage {...{ divinationRecords, compatibilityRecords, agentSessions }}
          onSelectDivination={handleSelectHistoryDivination} onSelectCompatibility={handleSelectHistoryCompatibility}
          onSelectChatSession={handleSelectHistoryChat} onDeleteRecord={handleDeleteHistoryRecord} />;
      case 'cases':
        return <CasesPage {...caseActions} cases={personalCases} activeCaseId={activeStoreCaseId}
          onSelectActiveCase={handleGlobalSelectCase} onOpenChart={openChartForCase}
          onTogglePin={handleToggleCasePin} onDeleteCase={handleDeleteCase} />;
      case 'fortune':
        return <FortunePage {...caseActions} cases={personalCases} initialCaseId={activeStoreCaseId}
          scope={fortuneScope} onSelectCase={handleGlobalSelectCase} onOpenConnect={openSettingsAi} onBackHome={openHome}
          onScopeChange={(nextScope) => { setFortuneScope(nextScope); fortune(nextScope); }} />;
      case 'tools':
        return <ToolsHubPage onOpenShortcut={openCustomShortcutTarget} />;
      case 'me':
        return <MePage activeCase={selectedHomeCase} caseCount={personalCases.length} aiActive={chatModeActive}
          historyCount={divinationRecords.length + compatibilityRecords.length + agentSessions.length}
          meritBoxUrl={MERIT_BOX_URL || undefined} pwaIsStandalone={pwa.isStandalone} pwaUpdateAvailable={pwa.updateAvailable}
          onInstallPwa={() => void handleInstallPwa()} onApplyPwaUpdate={applyPwaUpdate} onOpenCases={openCaseManager}
          onNewCase={openNewCase} onOpenCaseChart={openChartForCase} onOpenHistory={openHistory}
          onOpenTools={() => navigateToRoute('tools', { domain: 'me' })} onOpenFortune={() => fortune()}
          onOpenConnect={openSettingsAi} onOpenSettings={() => openSettings('general')} onOpenAbout={() => openSettings('about')} />;
      case 'connect':
        return <ConnectPage onNavigateHome={handleMobileBack} />;
      default:
        return null;
    }
  }

  const fade = activeRoute === 'home' || activeRoute === 'chart-input' || activeRoute === 'divination-input' || activeRoute === 'me';
  const enter = 'ws-view-enter [animation:ws-view-enter_var(--motion-base)_var(--ease-enter)_backwards]';
  return (
    <main className={cn(
      'workspace-main', home && 'is-home', result && 'is-result', resultMainClassName,
      'min-w-0 w-full min-[680px]:min-h-0 min-[680px]:w-auto min-[680px]:flex-auto',
      'max-[679px]:pt-[calc(46px+env(safe-area-inset-top,0px))]',
      idleHome && 'is-home-idle max-[679px]:flex max-[679px]:min-h-0 max-[679px]:flex-auto max-[679px]:flex-col max-[679px]:overflow-hidden',
      chatView && 'min-[680px]:flex min-[680px]:h-full min-[680px]:flex-col min-[680px]:overflow-hidden',
    )}>
      {idleHome && <HomeFortuneBar variant="mobile" homeFortune={homeFortunePreview} activeCase={selectedHomeCase}
        onPreload={() => preloadDomainAssets('fortune')} onClick={() => openCustomShortcutTarget('fortune')} />}
      <div className={cn(
        'workspace-page min-w-0 px-2 pt-1 pb-[calc(82px+env(safe-area-inset-bottom,0px))]',
        'min-[680px]:px-4 min-[680px]:pt-3 min-[680px]:pb-7 lg:px-6 lg:pt-5 lg:pb-9',
        home && 'max-[679px]:px-3.5 max-[679px]:pt-2.5 max-[679px]:pb-[calc(88px+env(safe-area-inset-bottom,0px))]',
        idleHome && 'max-[679px]:flex max-[679px]:min-h-0 max-[679px]:flex-auto max-[679px]:flex-col max-[679px]:overflow-hidden max-[679px]:pt-1.5 max-[679px]:pb-[calc(186px+env(safe-area-inset-bottom,0px))] [@media(max-width:679px)_and_(max-height:620px)]:overflow-y-auto',
        result && 'max-[679px]:px-2.5 max-[679px]:pb-[calc(24px+env(safe-area-inset-bottom,0px))] max-[379px]:px-1.5',
        chatView && 'min-[680px]:flex min-[680px]:h-full min-[680px]:min-h-0 min-[680px]:flex-col min-[680px]:overflow-hidden min-[680px]:pb-3.5 lg:pt-3.5 lg:pb-4',
      )}>
        <ChunkErrorBoundary resetKey={`${activeRoute}:${activeFeatureId}:${currentUtilityMainTab}:${currentNameCharSubTab}`}>
          <React.Suspense fallback={<WorkspaceSkeleton variant="page" />}>
            {!result && <div key={`route:${activeRoute}`} className={cn(
              'w-full min-w-0', fade ? 'ws-fade-in' : enter + ' max-[679px]:ws-app-push',
              home && 'flex flex-1 flex-col', idleHome && 'max-[679px]:min-h-0 max-[679px]:justify-center',
              chatView && 'min-[680px]:flex min-[680px]:min-h-0 min-[680px]:flex-1 min-[680px]:flex-col',
            )}>{renderPage()}</div>}
            {result && !readyResult && <WorkspaceSkeleton variant="page" />}
            <div hidden={!readyResult} className={cn(
              'workspace-result-stage-host w-full min-w-0 min-[680px]:flex min-[680px]:min-h-0 min-[680px]:flex-1 min-[680px]:flex-col min-[680px]:overflow-hidden',
              readyResult && enter,
            )}>{resultWorkbench}</div>
          </React.Suspense>
        </ChunkErrorBoundary>
        <footer className={cn(
          'workspace-global-footer mt-4 w-full shrink-0 px-3 pt-2 pb-0.5 text-center text-[11px] text-muted-foreground',
          (chatView || idleHome) && 'max-[679px]:hidden',
          (chatView || result) && 'min-[680px]:mt-0 min-[680px]:pt-1 min-[680px]:pb-1.5',
        )} aria-label="免责声明">
          <span>传统文化数术与文化娱乐参考，不作为医疗、法律或重大决策依据</span>
          <span aria-hidden="true" className="mx-1.5 opacity-45">·</span>
          <Button variant={null} size={null} type="button" onClick={() => openSettings('about')}
            className="cursor-pointer border-0 bg-transparent p-0 text-inherit underline-offset-2 hover:text-content-secondary hover:underline">关于</Button>
        </footer>
      </div>
    </main>
  );
}
