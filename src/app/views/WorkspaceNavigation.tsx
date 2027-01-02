import { Button } from '../../components/ui/button';
import * as React from 'react';
import { Clock, Compass, Dices, Download, Heart, Home, LayoutGrid, Settings, Sun, User } from 'lucide-react';
import {
  MOBILE_TOPBAR_CHROME_CLASS,
  MOBILE_TOPBAR_LEFT_CLASS,
  MOBILE_TOPBAR_TITLE_CLASS,
  MobileBackButton,
} from '../components/shared/MobileTopBar';
import { APP_NAME, MERIT_BOX_URL } from '../../brand-config';
import { type DivinationFormMethod } from '../../web/workspace/chart-tabs';
import { cn } from '../../lib/utils';
import { GlobalCaseSwitcher } from '../components/GlobalCaseSwitcher';
import { ChunkErrorBoundary } from '../components/WorkspaceSkeleton';
import { useOptionalWorkspaceShell } from '../contexts/WorkspaceContext';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { preloadDomainAssets } from '../preload-scheduler';
import { isStandaloneHomeMethod } from '../workspace-router';

import type { useWorkspaceRouteState } from '../hooks/useWorkspaceRouteState';
import type { useWorkspaceDialogs } from '../hooks/useWorkspaceDialogs';
import type { useWorkspaceCaseSelection } from '../hooks/useWorkspaceCaseSelection';
import type { useWorkspaceNavigation } from '../hooks/useWorkspaceNavigation';
import type { useWorkspaceBrowserNavigation } from '../hooks/useWorkspaceBrowserNavigation';

const NAV_TAB_APPEARANCE = {
  home: { Icon: Home, compactLabel: '首页', desktop: true, mobile: true },
  fortune: { Icon: Sun, compactLabel: '运势', desktop: true, mobile: false },
  'personal-chart': { Icon: Compass, compactLabel: '命盘', desktop: true, mobile: true },
  divination: { Icon: Dices, compactLabel: '占卜', desktop: true, mobile: true },
  tools: { Icon: LayoutGrid, compactLabel: '工具', desktop: true, mobile: false },
  me: { Icon: User, compactLabel: '我的', desktop: false, mobile: true },
} as const;

const FoldableDuoDock = React.lazy(() => import('./FoldableDuoDock').then(({ FoldableDuoDock }) => ({ default: FoldableDuoDock })));

type NavRouteSlice = Pick<ReturnType<typeof useWorkspaceRouteState>,
  'activeRoute' | 'activeDomain' | 'preferredPersonalChartTab' | 'currentDivinationMethod'
>;
type NavDialogsSlice = Pick<ReturnType<typeof useWorkspaceDialogs>,
  'setCaseEditorState' | 'pwa' | 'handleInstallPwa' | 'openSettings'
>;
type NavSelectionSlice = Pick<ReturnType<typeof useWorkspaceCaseSelection>,
  'sortedCases' | 'activeStoreCaseId' | 'handleGlobalSelectCase'
>;
type NavNavigationSlice = Pick<ReturnType<typeof useWorkspaceNavigation>,
  'navigateToRoute'
>;
type NavBrowserSlice = Pick<ReturnType<typeof useWorkspaceBrowserNavigation>,
  'showMobileBottomBar' | 'domainTabs' | 'showMobileBack' | 'handleMobileBack' | 'resolveMobileTitle'
>;

interface WorkspaceNavigationProps {
  route?: NavRouteSlice;
  dialogs?: NavDialogsSlice;
  selection?: NavSelectionSlice;
  navigation?: NavNavigationSlice;
  browser?: NavBrowserSlice;
  children: React.ReactNode;
  renderBrandSeal: (variant?: 'nav' | 'hero') => React.ReactNode;
}

interface WorkspaceNavChromeProps {
  route: NavRouteSlice;
  dialogs: NavDialogsSlice;
  selection: NavSelectionSlice;
  navigation: NavNavigationSlice;
  browser: NavBrowserSlice;
  renderBrandSeal: (variant?: 'nav' | 'hero') => React.ReactNode;
}

function buildChromeModel(route: NavRouteSlice, dialogs: NavDialogsSlice, navigation: NavNavigationSlice, browser: NavBrowserSlice) {
  const { activeDomain, preferredPersonalChartTab, currentDivinationMethod } = route;
  const defaultDivination = isStandaloneHomeMethod(currentDivinationMethod)
    ? 'liuyao'
    : (currentDivinationMethod as DivinationFormMethod);
  const navTabs = browser.domainTabs.map((tab) => ({
    ...tab,
    ...NAV_TAB_APPEARANCE[tab.id],
    active: activeDomain === tab.id,
    warm: () => preloadDomainAssets(tab.id, { defaultChart: preferredPersonalChartTab, defaultDivination }),
  }));
  return {
    navTabs,
    desktopTabs: navTabs.filter((tab) => tab.desktop),
    goHome: () => navigation.navigateToRoute('home', { domain: 'home' }),
    openCaseManager: () => navigation.navigateToRoute('cases', { domain: 'cases' }),
    openNewCase: () => dialogs.setCaseEditorState({ open: true, editingCase: null }),
  };
}

function renderNavTab(tab: ReturnType<typeof buildChromeModel>['navTabs'][number], variant: 'desktop' | 'mobile') {
  const { id, label, compactLabel, active, Icon, warm, onClick } = tab;
  const desktop = variant === 'desktop';
  return (
    <Button key={id} variant={null} size={null} onClick={onClick}
      onPointerEnter={warm} onPointerDown={warm} onFocus={warm}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'touch-manipulation select-none transition-colors hover:bg-hover hover:text-foreground',
        desktop && 'workspace-topbar-tab relative min-h-10 rounded-md px-3.5 text-sm font-semibold',
        variant === 'mobile' && 'workspace-mobile-bottom-tab flex-col gap-0.5 text-[10.5px]',
        active ? 'is-active text-primary-strong' : 'text-muted-foreground',
        active && desktop && 'font-extrabold after:absolute after:inset-x-3.5 after:bottom-0.5 after:h-0.5 after:rounded-full after:bg-primary',
      )}>
      {desktop ? label : (
        <>
          <span aria-hidden="true" className={cn(
            'workspace-mobile-bottom-mark grid h-6 w-9 place-items-center rounded-full', active && 'bg-accent',
          )}>
            <Icon className="size-4.5" strokeWidth={active ? 2.2 : 1.8} />
          </span>
          <span className="workspace-mobile-bottom-label">{compactLabel}</span>
        </>
      )}
    </Button>
  );
}

const WorkspaceNavigationHeaders = React.memo(function WorkspaceNavigationHeaders({
  route, dialogs, selection, navigation, browser, renderBrandSeal,
}: WorkspaceNavChromeProps) {
  const { desktopTabs, goHome, openCaseManager, openNewCase } = buildChromeModel(route, dialogs, navigation, browser);
  const { activeRoute, activeDomain } = route;
  const { pwa, handleInstallPwa, openSettings } = dialogs;
  const { sortedCases, activeStoreCaseId, handleGlobalSelectCase } = selection;
  const { showMobileBack, handleMobileBack, resolveMobileTitle } = browser;
  const switcher = (variant: 'desktop' | 'mobile') => (
    <GlobalCaseSwitcher variant={variant} cases={sortedCases} activeCaseId={activeStoreCaseId}
      onSelectCase={handleGlobalSelectCase} onOpenManage={openCaseManager} onNewCase={openNewCase} />
  );
  const buttonClass = 'workspace-topbar-action-btn inline-flex items-center gap-1.5';
  const iconClass = 'h-3.5 w-3.5 shrink-0';
  const actions = [
    {
      label: '安装', ariaLabel: '安装应用', title: '安装为独立应用', Icon: Download,
      visible: pwa.canNativeInstall && !pwa.isStandalone, onClick: () => void handleInstallPwa?.(),
    },
    {
      label: '历史', ariaLabel: '历史记录', title: '历史记录', Icon: Clock, visible: true,
      active: activeDomain === 'history', warm: () => preloadDomainAssets('history'),
      onClick: () => navigation.navigateToRoute('history', { domain: 'history' }),
    },
    {
      label: '设置', ariaLabel: '设置', title: '设置', Icon: Settings, visible: true,
      warm: () => preloadDomainAssets('settings'), onClick: () => openSettings('general'),
    },
  ];

  return (
    <>
      <header aria-label="桌面端主导航顶栏" className="workspace-topbar ws-glass-chrome sticky top-0 z-900 hidden h-14.5 shrink-0 items-center border-b border-border px-4 lg:flex lg:px-6">
        <div className="workspace-topbar-inner mx-auto flex w-full max-w-[var(--ws-canvas)] items-center justify-between gap-4">
          <Button variant="ghost" onClick={goHome} className="workspace-brand workspace-topbar-brand gap-2.5 px-1.5">
            {renderBrandSeal()}
            <strong className="workspace-topbar-brand-copy text-[17px] font-extrabold text-foreground">{APP_NAME}</strong>
          </Button>
          <nav aria-label="核心功能领域" className="workspace-topbar-nav flex items-center gap-1.5">
            {desktopTabs.map((tab) => renderNavTab(tab, 'desktop'))}
          </nav>
          <div className="workspace-topbar-actions flex shrink-0 items-center gap-2">
            {switcher('desktop')}
            {MERIT_BOX_URL ? (
              <a href={MERIT_BOX_URL} target="_blank" rel="noopener noreferrer"
                className={cn(buttonClass, 'text-[var(--accent-strong)] no-underline')}>
                <Heart className={cn(iconClass, 'fill-current')} aria-hidden="true" />
                <span>功德箱</span>
              </a>
            ) : null}
            {actions.filter(({ visible }) => visible).map(({ label, ariaLabel, title, Icon, active, warm, onClick }) =>
              <Button key={label} variant={null} size={null} aria-label={ariaLabel} title={title}
                aria-current={active ? 'page' : undefined} className={cn(buttonClass, active && 'is-active')}
                onPointerEnter={warm} onPointerDown={warm} onFocus={warm} onClick={onClick}>
                <Icon className={iconClass} aria-hidden="true" />
                <span className="hidden min-[920px]:inline">{label}</span>
              </Button>)}
          </div>
        </div>
      </header>

      <header className={cn('workspace-mobile-header fixed inset-x-0 top-0 z-900 min-[680px]:hidden', MOBILE_TOPBAR_CHROME_CLASS)}>
        <div className={cn('workspace-mobile-header-left', MOBILE_TOPBAR_LEFT_CLASS)}>
          {showMobileBack ? (
            <MobileBackButton ariaLabel={activeRoute === 'result' ? '返回修改' : '返回上一页'} onClick={handleMobileBack} />
          ) : (
            <Button variant="ghost" size="icon" className="workspace-mobile-brand-btn size-9 min-h-9 min-w-9 [@media(pointer:coarse)]:min-h-10.5 [@media(pointer:coarse)]:min-w-10.5" aria-label="返回首页" onClick={goHome}>
              {renderBrandSeal()}
            </Button>
          )}
          <strong className={MOBILE_TOPBAR_TITLE_CLASS}>{resolveMobileTitle()}</strong>
        </div>
        <div className="workspace-mobile-header-right flex min-w-0 items-center gap-1.5">
          {MERIT_BOX_URL && (
            <a href={MERIT_BOX_URL} target="_blank" rel="noopener noreferrer" data-testid="mobile-header-merit-box"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-border-contrast bg-accent px-2.5 text-xs font-bold text-primary-strong">
              <Heart className="size-3 fill-current" aria-hidden="true" />功德箱
            </a>
          )}
          {switcher('mobile')}
        </div>
      </header>
    </>
  );
});

const WorkspaceNavigationFooter = React.memo(function WorkspaceNavigationFooter({
  route, dialogs, selection, navigation, browser, renderBrandSeal,
}: WorkspaceNavChromeProps) {
  const showDuoDock = useMediaQuery('(min-width: 680px) and (max-width: 1023px)');
  const { navTabs, desktopTabs, goHome, openCaseManager, openNewCase } = buildChromeModel(route, dialogs, navigation, browser);
  const { pwa, handleInstallPwa, openSettings } = dialogs;
  const { sortedCases, activeStoreCaseId, handleGlobalSelectCase } = selection;

  return (
    <>
      {showDuoDock && <ChunkErrorBoundary resetKey="duo-dock"><React.Suspense fallback={null}><FoldableDuoDock
        activeRoute={route.activeRoute}
        activeDomain={route.activeDomain}
        tabs={desktopTabs}
        cases={sortedCases}
        activeCaseId={activeStoreCaseId}
        onSelectCase={handleGlobalSelectCase}
        onOpenCaseManager={openCaseManager}
        onNewCase={openNewCase}
        onGoHome={goHome}
        onOpenHistory={() => navigation.navigateToRoute('history', { domain: 'history' })}
        onOpenSettings={() => openSettings('general')}
        canInstallPwa={pwa.canNativeInstall && !pwa.isStandalone}
        onInstallPwa={() => void handleInstallPwa?.()}
        meritBoxUrl={MERIT_BOX_URL || undefined}
        renderBrandSeal={() => renderBrandSeal()}
      /></React.Suspense></ChunkErrorBoundary>}
      {browser.showMobileBottomBar && (
        <nav aria-label="移动端底部主导航" className={`workspace-mobile-bottombar ws-glass-chrome fixed inset-x-0 bottom-0 z-900
          grid h-[calc(52px+env(safe-area-inset-bottom,0px))] grid-cols-4 border-t border-border
          pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]
          min-[680px]:hidden
          `}>
          {navTabs.filter((tab) => tab.mobile).map((tab) => renderNavTab(tab, 'mobile'))}
        </nav>
      )}
    </>
  );
});

export function WorkspaceNavigation(props: WorkspaceNavigationProps) {
  const shell = useOptionalWorkspaceShell();
  const route = props.route ?? shell?.route;
  const dialogs = props.dialogs ?? shell?.dialogs;
  const selection = props.selection ?? shell?.selection;
  const navigation = props.navigation ?? shell?.navigation;
  const browser = props.browser ?? shell?.browser;
  if (!route || !dialogs || !selection || !navigation || !browser) {
    throw new Error('WorkspaceNavigation 必须在 WorkspaceProvider 内使用，或显式传入导航切片。');
  }
  const chromeProps: WorkspaceNavChromeProps = {
    route,
    dialogs,
    selection,
    navigation,
    browser,
    renderBrandSeal: props.renderBrandSeal,
  };

  return (
    <>
      <WorkspaceNavigationHeaders {...chromeProps} />
      {props.children}
      <WorkspaceNavigationFooter {...chromeProps} />
    </>
  );
}
