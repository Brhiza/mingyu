import * as React from 'react';
import { methodLabels, type Method } from '../../method-meta';
import { APP_NAME } from '../../brand-config';
import { PERSONAL_CHART_TABS } from '../../web/workspace/chart-tabs';
import { isWebAiConfigured, isWebAiEnabled } from '../../web/web-ai-core';
import { closeWorkspacePortalModals } from './useModalBackDismiss';
import type { TopDomainId, WorkspacePreferences } from '../workspace-catalog';
import {
  isStandaloneHomeMethod, parseWorkspaceLocation, resolveWorkspaceDocumentTitle,
  UTILITY_SINGLE_PAGE_TITLES,
} from '../workspace-router';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceChat } from './useWorkspaceChat';
import { readWorkspaceBackStack, type useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceResults } from './useWorkspaceResults';

export function useWorkspaceBrowserNavigation(
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'activeRoute'
    | 'activeMethod'
    | 'activeDomain'
    | 'isCompatibilityMode'
    | 'isRangeMode'
    | 'currentUtilityMainTab'
    | 'activeFeatureId'
    | 'fortuneScope'
    | 'currentNameCharSubTab'
    | 'setCurrentDivinationMethod'
    | 'setPreferredPersonalChartTab'
    | 'setCompatibilityMethod'
    | 'preferredPersonalChartTab'
    | 'currentDivinationMethod'
    | 'currentAlmanacSubTab'
    | 'compatibilityMethod'
    | 'activeDomainHint'
  >,
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'mobileResultAssistantOpen' | 'resultControllerRef' | 'activeResultMetaRef' | 'lastResultContextRef'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    'consumeModalBackPopState' | 'hasOpenWorkspaceModal'
  > & { isPortalModalOpen?: () => boolean },
  preferences: WorkspacePreferences,
  chat: Pick<ReturnType<typeof useWorkspaceChat>,
    'agentSessionsRef' | 'setActiveAgentSessionId'
  >,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    'navigateToRoute' | 'navBackStackRef'
  >,
  results: Pick<ReturnType<typeof useWorkspaceResults>,
    'restoreResultFromLocation' | 'callbacksRef'
  >,
) {
  const {
    activeRoute, activeMethod, activeDomain, isCompatibilityMode, isRangeMode, currentUtilityMainTab,
    activeFeatureId, fortuneScope, currentNameCharSubTab, setCurrentDivinationMethod,
    setPreferredPersonalChartTab, setCompatibilityMethod, preferredPersonalChartTab, currentDivinationMethod,
    currentAlmanacSubTab, compatibilityMethod, activeDomainHint,
  } = route;
  const { mobileResultAssistantOpen, resultControllerRef, activeResultMetaRef, lastResultContextRef } = resultState;
  const { consumeModalBackPopState, hasOpenWorkspaceModal, isPortalModalOpen } = dialogs;
  const { agentSessionsRef, setActiveAgentSessionId } = chat;
  const { navigateToRoute, navBackStackRef } = navigation;
  const { restoreResultFromLocation, callbacksRef } = results;

  const standalone = isStandaloneHomeMethod(activeMethod);
  const result = activeRoute === 'result';
  const resolveMobileTitle = (): string => {
    if (activeRoute === 'chat') return 'AI 对话';
    if (result && mobileResultAssistantOpen) return (isWebAiEnabled() && isWebAiConfigured()) ? 'AI 解读' : '专属提示词';
    if ((activeRoute === 'divination-input' || result) && standalone) return methodLabels[activeMethod] ?? '专项数术';
    const domainTitles: Partial<Record<TopDomainId, string>> = {
      home: APP_NAME, chat: 'AI 对话', fortune: '黄历运势', history: '历史记录', cases: '个人档案',
    };
    const domainTitle = domainTitles[activeDomain];
    if (domainTitle) return domainTitle;
    if (activeRoute === 'me') return '我的';
    if (activeRoute === 'tools') return '工具箱';
    if (activeDomain === 'personal-chart') {
      if (activeRoute === 'time-reverse') return '时辰逆推';
      if (result && !isCompatibilityMode) {
        return isRangeMode ? methodLabels[activeMethod] ?? '出生范围扫描'
          : PERSONAL_CHART_TABS.find(({ id }) => id === activeMethod)?.label ?? methodLabels[activeMethod] ?? '命盘排盘';
      }
      if (isRangeMode && !result) return '出生范围扫描';
      return isCompatibilityMode ? '双人合盘' : '命盘排盘';
    }
    if (activeRoute === 'utilities') return UTILITY_SINGLE_PAGE_TITLES[currentUtilityMainTab];
    if (activeDomain === 'connect') return '开发者接入';
    if (result) return methodLabels[activeMethod] ?? '占卜排盘';
    return activeDomain === 'utilities' ? UTILITY_SINGLE_PAGE_TITLES[currentUtilityMainTab] : '占卜起卦';
  };

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = resolveWorkspaceDocumentTitle({
      route: activeRoute, activeDomain, activeFeatureId, activeMethod, fortuneScope,
      currentUtilityMainTab, currentNameCharSubTab,
    });
  }, [activeRoute, activeDomain, activeFeatureId, activeMethod, fortuneScope, currentUtilityMainTab, currentNameCharSubTab]);

  React.useEffect(() => {
    closeWorkspacePortalModals();
  }, [activeRoute, activeDomain, activeMethod]);

  React.useEffect(() => {
    const handlePopState = () => {
      if (consumeModalBackPopState()) return;
      navBackStackRef.current = readWorkspaceBackStack(window.history.state);
      closeWorkspacePortalModals();
      const { location, history } = window;
      const parsed = parseWorkspaceLocation(location.pathname, location.search, preferences, history.state);
      const { route, domainHint: domain, divinationMethod, personalChartTab, compatibilityMethod, chatSessionId } = parsed;
      if (divinationMethod) setCurrentDivinationMethod(divinationMethod);
      if (personalChartTab) setPreferredPersonalChartTab(personalChartTab);
      if (compatibilityMethod) setCompatibilityMethod(compatibilityMethod);
      if (route === 'chat') {
        const matched = chatSessionId
          ? agentSessionsRef.current.find(({ id }) => id === chatSessionId)
          : undefined;
        if (matched) setActiveAgentSessionId(matched.id);
        else if (!chatSessionId) {
          const empty = agentSessionsRef.current.find((session) => session.messages.length === 0);
          setActiveAgentSessionId(empty?.id ?? '');
        }
      }
      navigateToRoute(route, { ...parsed, domain, historyMode: 'none', skipBackStack: true });

      if (parsed.route === 'result') {
        void restoreResultFromLocation(parsed);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [
    consumeModalBackPopState,
    navBackStackRef,
    navigateToRoute,
    preferences.defaultChartFeature,
    preferences.defaultDivinationFeature,
    restoreResultFromLocation,
  ]);

  const domainTabs = ([
    ['home', '首页'], ['fortune', '运势'], ['personal-chart', '命盘排盘'],
    ['divination', '占卜起卦'], ['tools', '工具箱'], ['me', '我的'],
  ] as const).map(([id, label]) => ({
    id, label, onClick: () => {
      const options = { domain: id, resetBackStack: true };
      if (id === 'personal-chart') return navigateToRoute('chart-input', {
        ...options, featureId: preferredPersonalChartTab, method: preferredPersonalChartTab,
      });
      if (id === 'divination') {
        const base = isStandaloneHomeMethod(currentDivinationMethod) ? 'liuyao' : currentDivinationMethod;
        if (base !== currentDivinationMethod) setCurrentDivinationMethod(base);
        return navigateToRoute('divination-input', { ...options, featureId: base, method: base as Method });
      }
      if (id === 'fortune') return navigateToRoute(id, { ...options, featureId: id, method: id });
      navigateToRoute(id, options);
    },
  }));
  const showMobileBottomBar = activeRoute === 'home' || activeRoute === 'chart-input' || activeRoute === 'me'
    || (activeRoute === 'divination-input' && !standalone);
  const showMobileBack = ['result', 'fortune', 'cases', 'history', 'tools', 'time-reverse', 'utilities', 'connect', 'chat'].includes(activeRoute)
    || (activeRoute === 'divination-input' && standalone);
  const handleMobileBack = () => {
    if (isPortalModalOpen?.()) return;
    if (
      activeRoute === 'result' &&
      mobileResultAssistantOpen &&
      resultControllerRef.current?.isMobileAssistantOpen()
    ) {
      resultControllerRef.current.setMobileAssistantOpen(false);
      return;
    }

    while (navBackStackRef.current.length > 0) {
      const prev = navBackStackRef.current.pop()!;
      const sameAsCurrent =
        prev.route === activeRoute &&
        prev.method === activeMethod &&
        prev.featureId === activeFeatureId &&
        (prev.route !== 'utilities' ||
          (prev.utilityMainTab === currentUtilityMainTab &&
            prev.almanacSubTab === currentAlmanacSubTab &&
            prev.nameCharSubTab === currentNameCharSubTab));
      if (sameAsCurrent || prev.route === 'result') continue;
      const { route, ...location } = prev;
      return navigateToRoute(route, { ...location, historyMode: 'replace', skipBackStack: true });
    }

    if (activeRoute === 'time-reverse') {
      navigateToRoute('chart-input', {
        featureId: isCompatibilityMode ? 'compatibility' : preferredPersonalChartTab,
        method: isCompatibilityMode ? compatibilityMethod : preferredPersonalChartTab,
        domain: 'personal-chart',
        historyMode: 'replace',
        skipBackStack: true,
      });
      return;
    }
    if (activeRoute === 'result') {
      callbacksRef.current.onBackToForm(
        activeMethod,
        activeResultMetaRef.current.mode,
        resultControllerRef.current?.getResultViewState() ?? lastResultContextRef.current.viewState,
      );
      return;
    }
    if (activeRoute === 'utilities' || (activeRoute === 'divination-input' && standalone)) {
      return navigateToRoute('tools', {
        domain: activeRoute === 'utilities' && activeDomainHint === 'me' ? 'me' : 'tools',
        historyMode: 'replace',
        skipBackStack: true,
      });
    }
    if (activeRoute === 'chat') {
      const domain = activeDomainHint === 'history' ? 'history' : 'home';
      return navigateToRoute(domain, { domain, historyMode: 'replace', skipBackStack: true });
    }
    const isNarrowMobile = typeof window !== 'undefined' && window.innerWidth < 680;
    if (
      isNarrowMobile &&
      (activeRoute === 'cases' ||
        activeRoute === 'history' ||
        activeRoute === 'connect' ||
        (activeRoute === 'tools' && activeDomainHint === 'me'))
    ) {
      navigateToRoute('me', { domain: 'me', historyMode: 'replace', skipBackStack: true });
      return;
    }
    navigateToRoute('home', { domain: 'home', historyMode: 'replace', skipBackStack: true });
  };
  const edgeSwipeEnabled = showMobileBack && !hasOpenWorkspaceModal;

  return {
    showMobileBottomBar, domainTabs, showMobileBack, handleMobileBack, resolveMobileTitle,
    edgeSwipeEnabled,
  };
}
