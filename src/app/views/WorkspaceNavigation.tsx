import { Button } from '../../components/ui/button';
import * as React from 'react';
import { ChevronLeft, Clock, Compass, Dices, Download, Heart, Home, LayoutGrid, Settings, Sun, User } from 'lucide-react';
import { APP_NAME, MERIT_BOX_URL } from '../../brand-config';
import { type DivinationFormMethod } from '../../web/workspace/chart-tabs';
import { cn } from '../../lib/utils';
import { GlobalCaseSwitcher } from '../components/GlobalCaseSwitcher';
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

interface WorkspaceNavigationProps {
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeRoute' | 'activeDomain' | 'preferredPersonalChartTab' | 'currentDivinationMethod'
  >;
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'setCaseEditorState' | 'pwa' | 'handleInstallPwa' | 'openSettings'
  >;
  selection: Pick<ReturnType<typeof useWorkspaceCaseSelection>,
    'sortedCases' | 'activeStoreCaseId' | 'handleGlobalSelectCase'
  >;
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute'
  >;
  browser: Pick<ReturnType<typeof useWorkspaceBrowserNavigation>,
    'showMobileBottomBar' | 'domainTabs' | 'showMobileBack' | 'handleMobileBack' | 'resolveMobileTitle'
  >;
  children: React.ReactNode;
  renderBrandSeal: (variant?: 'nav' | 'hero') => React.ReactNode;
}

export function WorkspaceNavigation({
  route, dialogs, selection, navigation, browser, children, renderBrandSeal,
}: WorkspaceNavigationProps) {
  const { activeRoute, activeDomain, preferredPersonalChartTab, currentDivinationMethod } = route;
  const { setCaseEditorState, pwa, handleInstallPwa, openSettings } = dialogs;
  const { sortedCases, activeStoreCaseId, handleGlobalSelectCase } = selection;
  const { navigateToRoute } = navigation;
  const { showMobileBottomBar, domainTabs, showMobileBack, handleMobileBack, resolveMobileTitle } = browser;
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
  const renderNavigationActions = (variant: 'desktop' | 'rail') => {
    const rail = variant === 'rail';
    const buttonClass = rail
      ? 'workspace-rail-util-btn'
      : 'workspace-topbar-action-btn inline-flex items-center gap-1.5';
    const iconClass = rail ? 'h-4 w-4' : 'h-3.5 w-3.5 shrink-0';
    const actions = [
      {
        label: '安装', ariaLabel: '安装应用', title: '安装为独立应用', Icon: Download,
        visible: pwa.canNativeInstall && !pwa.isStandalone, onClick: () => void handleInstallPwa(),
      },
      {
        label: '历史', ariaLabel: '历史记录', title: '历史记录', Icon: Clock, visible: true,
        active: activeDomain === 'history', warm: () => preloadDomainAssets('history'),
        onClick: () => navigateToRoute('history', { domain: 'history' }),
      },
      {
        label: '设置', ariaLabel: '设置', title: '设置', Icon: Settings, visible: true,
        warm: () => preloadDomainAssets('settings'), onClick: () => openSettings('general'),
      },
    ];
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
        {actions.filter(({ visible }) => visible).map(({ label, ariaLabel, title, Icon, active, warm, onClick }) =>
          <Button key={label} variant={null} size={null} aria-label={ariaLabel} title={title}
            aria-current={active ? 'page' : undefined} className={cn(buttonClass, active && 'is-active')}
            onPointerEnter={warm} onPointerDown={warm} onFocus={warm} onClick={onClick}>
            <Icon className={iconClass} aria-hidden="true" />
            {!rail && <span className="hidden min-[920px]:inline">{label}</span>}
          </Button>)}
      </>
    );
  };

  const goHome = () => navigateToRoute('home', { domain: 'home' });
  const renderTab = (tab: (typeof navTabs)[number], variant: 'desktop' | 'rail' | 'mobile') => {
    const { id, label, compactLabel, active, Icon, warm, onClick } = tab;
    const desktop = variant === 'desktop';
    const rail = variant === 'rail';
    return (
      <Button key={id} variant={null} size={null} onClick={onClick}
        onPointerEnter={warm} onPointerDown={warm} onFocus={warm}
        aria-label={rail ? label : undefined} aria-current={active ? 'page' : undefined}
        className={cn(
          'touch-manipulation select-none transition-colors hover:bg-hover hover:text-foreground',
          desktop && 'workspace-topbar-tab relative min-h-10 rounded-md px-3.5 text-sm font-semibold',
          rail && 'workspace-rail-tab min-h-13 w-14 flex-col gap-0.5 rounded-xl p-1 text-[10.5px]',
          variant === 'mobile' && 'workspace-mobile-bottom-tab flex-col gap-0.5 text-[10.5px]',
          active ? 'is-active text-primary-strong' : 'text-muted-foreground',
          active && desktop && 'font-extrabold after:absolute after:inset-x-3.5 after:bottom-0.5 after:h-0.5 after:rounded-full after:bg-primary',
        )}>
        {desktop ? label : (
          <>
            <span aria-hidden="true" className={cn(
              'grid h-6 w-9 place-items-center rounded-full', active && 'bg-accent',
              rail ? 'workspace-rail-mark w-11' : 'workspace-mobile-bottom-mark',
            )}>
              <Icon className="size-4.5" strokeWidth={active ? 2.2 : 1.8} />
            </span>
            <span className={rail ? 'workspace-rail-label' : 'workspace-mobile-bottom-label'}>{compactLabel}</span>
          </>
        )}
      </Button>
    );
  };

  return (
    <>
      <header aria-label="桌面端主导航顶栏" className="workspace-topbar sticky top-0 z-900 hidden h-14.5 shrink-0 items-center border-b border-border bg-popover px-[clamp(16px,3vw,36px)] backdrop-blur-lg lg:flex">
        <div className="workspace-topbar-inner mx-auto flex w-full max-w-[var(--ws-canvas)] items-center justify-between gap-4">
          <Button variant="ghost" onClick={goHome} className="workspace-brand workspace-topbar-brand gap-2.5 px-1.5">
            {renderBrandSeal()}
            <strong className="workspace-topbar-brand-copy text-[17px] font-extrabold text-foreground">{APP_NAME}</strong>
          </Button>
          <nav aria-label="核心功能领域" className="workspace-topbar-nav flex items-center gap-1.5">
            {desktopTabs.map(tab => renderTab(tab, 'desktop'))}
          </nav>
          <div className="workspace-topbar-actions flex shrink-0 items-center gap-2">
            {renderNavigationActions('desktop')}
          </div>
        </div>
      </header>

      <aside aria-label="折叠屏侧边导航轨" className="workspace-foldable-rail sticky top-0 z-900 hidden h-dvh w-17 shrink-0 flex-col items-center justify-between gap-2.5 border-r border-border bg-popover px-1.5 pt-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] min-[680px]:flex lg:hidden">
        <Button variant="ghost" size="icon" className="workspace-foldable-rail-brand size-auto rounded-xl"
          aria-label="返回首页" title={APP_NAME} onClick={goHome}>
          {renderBrandSeal()}
        </Button>
        <nav aria-label="核心功能领域" className="workspace-foldable-rail-nav flex w-full flex-col items-center gap-1.5">
          {desktopTabs.map(tab => renderTab(tab, 'rail'))}
        </nav>
        <div className="workspace-foldable-rail-footer flex w-full flex-col items-center gap-1.5">
          {renderNavigationActions('rail')}
        </div>
      </aside>

      <header className={`workspace-mobile-header fixed inset-x-0 top-0 z-900 flex h-[calc(46px+env(safe-area-inset-top,0px))]
        items-center justify-between gap-2 border-b border-border bg-popover pb-1
        pt-[env(safe-area-inset-top,0px)] pl-[max(10px,env(safe-area-inset-left,0px))]
        pr-[max(10px,env(safe-area-inset-right,0px))] backdrop-blur-lg min-[680px]:hidden`}>
        <div className="workspace-mobile-header-left flex min-w-0 items-center gap-1.5">
          {showMobileBack ? (
            <Button variant="ghost" size="icon" className="workspace-mobile-back size-9 bg-muted"
              aria-label={activeRoute === 'result' ? '返回修改' : '返回上一页'} onClick={handleMobileBack}>
              <ChevronLeft className="size-5" />
            </Button>
          ) : (
            <Button variant="ghost" size="icon" className="workspace-mobile-brand-btn"
              aria-label="返回首页" onClick={goHome}>
              {renderBrandSeal()}
            </Button>
          )}
          <strong className="workspace-mobile-header-title truncate text-[14.5px] font-extrabold text-foreground">{resolveMobileTitle()}</strong>
        </div>
        <div className="workspace-mobile-header-right flex min-w-0 items-center gap-1.5">
          {MERIT_BOX_URL && (
            <a href={MERIT_BOX_URL} target="_blank" rel="noopener noreferrer" data-testid="mobile-header-merit-box"
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-border-contrast bg-accent px-2.5 text-xs font-bold text-primary-strong">
              <Heart className="size-3 fill-current" aria-hidden="true" />功德箱
            </a>
          )}
          {renderCaseSwitcher('mobile')}
        </div>
      </header>
      {children}
      {showMobileBottomBar && (
        <nav aria-label="移动端底部主导航" className={`workspace-mobile-bottombar fixed inset-x-0 bottom-0 z-900
          grid h-[calc(52px+env(safe-area-inset-bottom,0px))] grid-cols-4 border-t border-border bg-popover
          pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]
          backdrop-blur-lg min-[680px]:hidden
          `}>
          {navTabs.filter(tab => tab.mobile).map(tab => renderTab(tab, 'mobile'))}
        </nav>
      )}
    </>
  );
}
